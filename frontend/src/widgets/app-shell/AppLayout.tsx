import { useState } from "react";
import { Navigate, Outlet } from "react-router-dom";
import { Icon } from "@/shared/ui/Icon";
import { getEventReviewStatus } from "@/entities/event/model";
import { useAppData } from "@/app/providers/DataProvider";
import { useRouter } from "@/app/router/RouterContext";
import { Sidebar } from "@/widgets/app-shell/Sidebar";
import { Topbar } from "@/widgets/app-shell/Topbar";
import { Toast } from "@/widgets/app-shell/Toast";
import { TableDrawer } from "@/widgets/drawers/TableDrawer";
import { EventDrawer } from "@/widgets/drawers/EventDrawer";
import { PeriodDialog } from "@/widgets/drawers/PeriodDialog";
import { AssistantDrawer } from "@/widgets/drawers/AssistantDrawer";
import { ZoneEditorDialog } from "@/features/zone-editor/ZoneEditorDialog";
import { aggregateHourlyOccupancy } from "@/shared/api/backendClient";

export function AppLayout() {
  const [menuOpen, setMenuOpen] = useState(false);
  const { page, restaurant, period, periodLabel, params, go } = useRouter();
  const {
    user,
    logout,
    modules,
    venues,
    rules,
    reviews,
    scenariosByVenue,
    hourlyOccupancyByVenue,
    summaryByVenue,
    videoTimes,
    setVideoTime,
    allTables,
    allEvents,
    saveReview,
    confirmCleaning,
    activeModal,
    openPeriodModal,
    openAssistantModal,
    closeModal,
    toastMessage,
    showToast,
    backendConnected,
    backendError,
    refreshPlatform,
  } = useAppData();

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  const newEventsCount = allEvents.filter(
    (e) => getEventReviewStatus(e.id, reviews) === "new"
  ).length;
  const criticalAlertsCount = allEvents.filter(
    (e) => e.color === "red" && getEventReviewStatus(e.id, reviews) === "new"
  ).length;

  const activeTable =
    activeModal?.type === "table"
      ? scenariosByVenue[activeModal.venue]
          .evaluateAt(videoTimes[activeModal.venue], rules)
          .tables.find((t) => t.id === activeModal.tableId) ?? null
      : null;

  const activeEvent =
    activeModal?.type === "event"
      ? allEvents.find((e) => e.id === activeModal.eventId) ?? null
      : null;

  const todayDate = new Date();
  const weekStartDate = new Date(todayDate);
  weekStartDate.setDate(weekStartDate.getDate() - 6);
  const defaultFrom = weekStartDate.toISOString().slice(0, 10);
  const defaultTo = todayDate.toISOString().slice(0, 10);

  const scopedHourly = aggregateHourlyOccupancy(hourlyOccupancyByVenue, restaurant);
  const peakGuests =
    restaurant === "all"
      ? summaryByVenue.pat.peakGuests + summaryByVenue.pok.peakGuests
      : summaryByVenue[restaurant].peakGuests;

  return (
    <>
      <Sidebar
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        user={user}
        onLogout={logout}
        modules={modules}
        venuesCount={venues.length}
        backendConnected={backendConnected}
        newEventsCount={newEventsCount}
        criticalAlertsCount={criticalAlertsCount}
      />

      <Topbar
        venues={venues}
        hasNewEvents={newEventsCount > 0}
        criticalAlertsCount={criticalAlertsCount}
        onOpenMenu={() => setMenuOpen((prev) => !prev)}
        onOpenPeriod={openPeriodModal}
      />

      <main className="main" id="main">
        {backendError ? (
          <div className="backend-banner">
            <strong>Подключение к backend:</strong> {backendError}
          </div>
        ) : null}
        <Outlet />
      </main>

      <button type="button" className="ai-launcher" onClick={openAssistantModal}>
        <Icon name="spark" />
        <span>ИИ-помощник</span>
      </button>

      <TableDrawer
        table={activeTable}
        scenario={activeTable ? scenariosByVenue[activeTable.venue] : null}
        currentTime={activeTable ? videoTimes[activeTable.venue] : 0}
        rules={rules}
        onTimeChange={(sec) => {
          if (activeTable) setVideoTime(activeTable.venue, sec);
        }}
        onConfirmCleaning={confirmCleaning}
        onClose={closeModal}
      />

      <EventDrawer
        event={activeEvent}
        scenario={activeEvent ? scenariosByVenue[activeEvent.venue] : null}
        currentTime={activeEvent ? videoTimes[activeEvent.venue] : 0}
        review={activeEvent ? reviews[activeEvent.id] : undefined}
        defaultOwner={user.name}
        modules={modules}
        onTimeChange={(sec) => {
          if (activeEvent) setVideoTime(activeEvent.venue, sec);
        }}
        onSaveReview={saveReview}
        onClose={closeModal}
      />

      <PeriodDialog
        open={activeModal?.type === "period"}
        period={period}
        from={params.get("from") ?? defaultFrom}
        to={params.get("to") ?? defaultTo}
        onApplyPreset={(preset) =>
          go(page, { period: preset, from: null, to: null }, true)
        }
        onApplyCustom={(from, to) =>
          go(page, { period: "custom", from, to }, true)
        }
        onError={showToast}
        onClose={closeModal}
      />

      <AssistantDrawer
        open={activeModal?.type === "assistant"}
        scope={restaurant}
        periodLabel={periodLabel}
        tables={allTables}
        hourlyOccupancy={scopedHourly}
        peakGuests={peakGuests}
        rules={rules}
        onNavigate={(targetPage, patch) => go(targetPage, patch, false)}
        onClose={closeModal}
      />

      {activeModal?.type === "zones" ? (
        <ZoneEditorDialog
          open
          venueId={activeModal.venue}
          cameraId={activeModal.cameraId}
          venueName={
            venues.find((v) => v.id === activeModal.venue)?.name ?? activeModal.venue
          }
          videoFilename={
            scenariosByVenue[activeModal.venue].subtitle.split(" · ")[0] ||
            "camera.mp4"
          }
          durationSeconds={scenariosByVenue[activeModal.venue].durationSeconds}
          onClose={closeModal}
          onSavedAndUpdated={async (msg) => {
            await refreshPlatform();
            showToast(msg);
          }}
        />
      ) : null}

      <Toast message={toastMessage} />
    </>
  );
}
