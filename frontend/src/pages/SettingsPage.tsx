import { aggregateHourlyOccupancy } from "@/shared/api/backendClient";
import { createAndDownloadReport } from "@/features/report-export/exportWorkbook";
import { RulesForm } from "@/features/rules-editor/RulesForm";
import { PageHead } from "@/widgets/app-shell/PageHead";
import { useAppData } from "@/app/providers/DataProvider";
import { useRouter } from "@/app/router/RouterContext";

export function SettingsPage() {
  const { restaurant, period, periodLabel, dataDate } = useRouter();
  const {
    rules,
    saveRules,
    restoreRules,
    allTables,
    cameras,
    hourlyOccupancyByVenue,
    allEvents,
    reviews,
    saveReport,
  } = useAppData();

  function handleExport() {
    const report = createAndDownloadReport({
      module: "all",
      withMetrics: true,
      withEvents: true,
      scope: restaurant,
      period,
      periodLabel,
      dataDate,
      cameraId: null,
      tables: allTables,
      hourlyOccupancy: aggregateHourlyOccupancy(hourlyOccupancyByVenue, restaurant),
      events: allEvents,
      reviews,
      rules,
    });
    saveReport(report);
  }

  return (
    <>
      <PageHead
        title="Нормативы и настройки"
        subtitle="Правила, по которым система выделяет эпизоды для проверки."
        onExport={handleExport}
      />

      <RulesForm
        key={JSON.stringify(rules)}
        rules={rules}
        camerasCount={cameras.length}
        tablesCount={allTables.length}
        onSave={saveRules}
        onRestore={restoreRules}
      />
    </>
  );
}
