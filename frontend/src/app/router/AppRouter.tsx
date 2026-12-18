import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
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
import {
  APP_ROUTES,
  LEGACY_ROUTE_REDIRECTS,
  ROUTE_PATHS,
  type AppRoutePage,
} from "@/app/router/routes";

function LegacyRedirect({ to }: { to: AppRoutePage }) {
  const { search } = useLocation();
  return <Navigate to={`${ROUTE_PATHS[to]}${search}`} replace />;
}

export function AppRouter() {
  const pages: Record<AppRoutePage, ReactNode> = {
    home: <HomePage />,
    monitoring: <MonitoringCamerasPage />,
    service: <ServicePage />,
    occupancy: <OccupancyPage />,
    staff: <StaffPage />,
    events: <EventsPage />,
    reports: <ReportsPage />,
    forecast: <ForecastPage />,
    settings: <SettingsPage />,
  };

  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<AppLayout />}>
        {APP_ROUTES.map(({ page, path }) => (
          <Route key={page} path={path} element={pages[page]} />
        ))}
        {Object.entries(LEGACY_ROUTE_REDIRECTS).map(([path, target]) => (
          <Route key={path} path={path} element={<LegacyRedirect to={target} />} />
        ))}
      </Route>
      <Route path="*" element={<Navigate to="/home" replace />} />
    </Routes>
  );
}
