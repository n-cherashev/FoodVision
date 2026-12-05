using System.Collections.Concurrent;
using System.Text;
using System.Text.Json;
using FoodVision.Api.Presentation;
using FoodVision.Tables.Contracts;

namespace FoodVision.Api.Services;

public sealed class NotificationService(
    IHttpClientFactory httpClientFactory,
    PlatformStateStore stateStore,
    RealtimeEventsHub eventsHub,
    ILogger<NotificationService> logger)
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private readonly ConcurrentDictionary<string, DateTimeOffset> _needsCleaningSince = new(StringComparer.Ordinal);
    private readonly ConcurrentDictionary<string, bool> _cleaningOverdueSent = new(StringComparer.Ordinal);
    private readonly ConcurrentDictionary<string, DateTimeOffset> _lastEventAlertAt = new(StringComparer.Ordinal);

    public async Task NotifyOnObservationAsync(
        TableSessionStateDto state,
        IReadOnlyList<ObservationEventRequest>? serviceEvents,
        CancellationToken ct = default)
    {
        try
        {
            var settings = await stateStore.GetNotificationSettingsAsync(ct);
            var rules = await stateStore.GetRulesAsync(ct);
            var key = $"{state.SessionId}:{state.TableId}";

            // Track overdue cleaning SLA (rules.Clean minutes in NeedsCleaning)
            if (string.Equals(state.CleaningStatus, "NeedsCleaning", StringComparison.OrdinalIgnoreCase) && !state.IsOccupied)
            {
                var since = _needsCleaningSince.GetOrAdd(key, _ => DateTimeOffset.UtcNow);
                var elapsed = DateTimeOffset.UtcNow - since;
                if (elapsed.TotalMinutes >= Math.Max(1, rules.Clean) &&
                    _cleaningOverdueSent.TryAdd(key, true))
                {
                    var alertMsg = $"Стол {state.TableId} ({state.RestaurantId}): просрочена уборка (> {rules.Clean} мин)";
                    await eventsHub.BroadcastAsync(new
                    {
                        type = "critical_alert",
                        eventType = "CleaningOverdue",
                        sessionId = state.SessionId,
                        tableId = state.TableId,
                        description = alertMsg,
                        timestamp = DateTimeOffset.UtcNow,
                    }, ct);

                    if (settings.Enabled && settings.NotifyCleaningOverdue)
                    {
                        await DeliverAsync(settings, "CleaningOverdue", state.SessionId, state.TableId, alertMsg, null, ct);
                    }
                }
            }
            else
            {
                _needsCleaningSince.TryRemove(key, out _);
                _cleaningOverdueSent.TryRemove(key, out _);
            }

            if (serviceEvents is not { Count: > 0 })
                return;

            foreach (var evt in serviceEvents)
            {
                var isSla = string.Equals(evt.EventType, "SlaOverdue", StringComparison.OrdinalIgnoreCase);
                var isStaffIncident = evt.EventType is "PostUnattended" or "BreakExceeded" or "PhoneUsageDetected";
                var isQuality = string.Equals(evt.EventType, "CameraQualityAlert", StringComparison.OrdinalIgnoreCase);
                if (!isSla && !isStaffIncident && !isQuality)
                    continue;

                var dedupKey = $"{key}:{evt.EventType}";
                var now = DateTimeOffset.UtcNow;
                if (_lastEventAlertAt.TryGetValue(dedupKey, out var last) && (now - last).TotalSeconds < 20)
                    continue;
                _lastEventAlertAt[dedupKey] = now;

                await eventsHub.BroadcastAsync(new
                {
                    type = "critical_alert",
                    eventType = evt.EventType,
                    sessionId = state.SessionId,
                    tableId = state.TableId,
                    description = evt.Description,
                    clipUrl = evt.ClipUrl,
                    timestamp = now,
                }, ct);

                if (!settings.Enabled)
                    continue;
                if (isSla && !settings.NotifySlaOverdue)
                    continue;
                if (isStaffIncident && !settings.NotifyStaffIncidents)
                    continue;

                await DeliverAsync(settings, evt.EventType, state.SessionId, state.TableId, evt.Description, evt.ClipUrl, ct);
            }
        }
        catch (Exception ex)
        {
            logger.LogDebug(ex, "Notification dispatch skipped");
        }
    }

    public async Task<(bool Ok, string Message)> SendTestAsync(NotificationSettingsDto settings, CancellationToken ct = default)
    {
        var hasTarget = (!string.IsNullOrWhiteSpace(settings.TelegramBotToken) && !string.IsNullOrWhiteSpace(settings.TelegramChatId))
                        || !string.IsNullOrWhiteSpace(settings.WebhookUrl);
        if (!hasTarget)
        {
            return (false, "Укажите Telegram Bot Token + Chat ID или Webhook URL.");
        }

        await DeliverAsync(
            settings,
            "TestNotification",
            "test",
            "T-01",
            "Тестовое уведомление Restovision: канал оповещений работает.",
            null,
            ct);
        return (true, "Тестовое уведомление отправлено.");
    }

    private async Task DeliverAsync(
        NotificationSettingsDto settings,
        string eventType,
        string sessionId,
        string tableId,
        string description,
        string? clipUrl,
        CancellationToken ct)
    {
        var client = httpClientFactory.CreateClient("notifications");
        client.Timeout = TimeSpan.FromSeconds(5);

        if (!string.IsNullOrWhiteSpace(settings.TelegramBotToken) && !string.IsNullOrWhiteSpace(settings.TelegramChatId))
        {
            try
            {
                var tgUrl = $"https://api.telegram.org/bot{settings.TelegramBotToken.Trim()}/sendMessage";
                var eventLabel = FormatEventTypeRu(eventType);
                var text = $"[Restovision · {eventLabel}]\nЗона/Стол: {tableId} ({sessionId})\n{description}"
                    + (string.IsNullOrWhiteSpace(clipUrl) ? "" : $"\nВидеоклип: {clipUrl}");
                var body = JsonSerializer.Serialize(new
                {
                    chat_id = settings.TelegramChatId.Trim(),
                    text,
                }, JsonOptions);
                using var content = new StringContent(body, Encoding.UTF8, "application/json");
                using var res = await client.PostAsync(tgUrl, content, ct);
                if (!res.IsSuccessStatusCode)
                    logger.LogWarning("Telegram sendMessage returned {Status}", res.StatusCode);
            }
            catch (Exception ex)
            {
                logger.LogWarning(ex, "Telegram notification failed");
            }
        }

        if (!string.IsNullOrWhiteSpace(settings.WebhookUrl))
        {
            try
            {
                var body = JsonSerializer.Serialize(new
                {
                    eventType,
                    sessionId,
                    tableId,
                    description,
                    clipUrl,
                    timestamp = DateTimeOffset.UtcNow,
                }, JsonOptions);
                using var content = new StringContent(body, Encoding.UTF8, "application/json");
                using var res = await client.PostAsync(settings.WebhookUrl.Trim(), content, ct);
                if (!res.IsSuccessStatusCode)
                    logger.LogWarning("Webhook notification returned {Status}", res.StatusCode);
            }
            catch (Exception ex)
            {
                logger.LogWarning(ex, "Webhook notification failed");
            }
        }
    }

    private static string FormatEventTypeRu(string eventType) => eventType switch
    {
        "SlaOverdue" => "Превышено ожидание официанта",
        "CleaningOverdue" => "Просрочена уборка стола",
        "PostUnattended" => "Пост персонала без сотрудника",
        "BreakExceeded" => "Превышен перерыв персонала",
        "PhoneUsageDetected" => "Телефон на стационарном посту",
        "CameraQualityAlert" => "Проблема качества камеры",
        "TestNotification" => "Тестовое уведомление",
        _ => "Системное событие",
    };
}
