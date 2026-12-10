import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AppLayout } from "@/widgets/app-shell/AppLayout";
import { LoginPage } from "@/pages/LoginPage";
import { HomePage } from "@/pages/HomePage";
import { MonitoringCamerasPage } from "@/pages/MonitoringCamerasPage";
import { ServicePage } from "@/pages/ServicePage";
import { OccupancyPage } from "@/pages/OccupancyPage";
import { StaffPage } from "@/pages/StaffPage";
import { EventsPage } from "@/pages/EventsPage";
import { ReportsPage } from "@/pages/ReportsPage";
import { ForecastPage } from "@/pages/ForecastPage";
import { SettingsPage } from "@/pages/SettingsPage";
import { LEGACY_ROUTE_REDIRECTS, ROUTE_PATHS, type AppRoutePage } from "@/app/router/routes";

function LegacyRedirect({ to }: { to: AppRoutePage }) {
  const { search } = useLocation();
  return <Navigate to={`${ROUTE_PATHS[to]}${search}`} replace />;
}

export function AppRouter() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<AppLayout />}>
        <Route path="/home" element={<HomePage />} />
        <Route path="/monitoring" element={<MonitoringCamerasPage />} />
        <Route path="/monitoring/service" element={<ServicePage />} />
        <Route path="/monitoring/occupancy" element={<OccupancyPage />} />
        <Route path="/monitoring/staff" element={<StaffPage />} />
        {Object.entries(LEGACY_ROUTE_REDIRECTS).map(([path, target]) => (
          <Route key={path} path={path} element={<LegacyRedirect to={target} />} />
        ))}
        <Route path="/events" element={<EventsPage />} />
        <Route path="/reports" element={<ReportsPage />} />
        <Route path="/forecast" element={<ForecastPage />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/home" replace />} />
    </Routes>
  );
}
