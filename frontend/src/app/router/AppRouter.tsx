import { Navigate, Route, Routes } from "react-router-dom";
import { AppLayout } from "@/widgets/app-shell/AppLayout";
import { LoginPage } from "@/pages/LoginPage";
import { HomePage } from "@/pages/HomePage";
import { ModuleEntryPage } from "@/pages/ModuleEntryPage";
import { EventsPage } from "@/pages/EventsPage";
import { ReportsPage } from "@/pages/ReportsPage";
import { ForecastPage } from "@/pages/ForecastPage";
import { SettingsPage } from "@/pages/SettingsPage";
import { StaffPage } from "@/pages/StaffPage";

export function AppRouter() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<AppLayout />}>
        <Route path="/home" element={<HomePage />} />
        <Route path="/tables" element={<ModuleEntryPage moduleId="tables" />} />
        <Route path="/service" element={<ModuleEntryPage moduleId="service" />} />
        <Route path="/occupancy" element={<ModuleEntryPage moduleId="occupancy" />} />
        <Route path="/staff" element={<StaffPage />} />
        <Route path="/events" element={<EventsPage />} />
        <Route path="/reports" element={<ReportsPage />} />
        <Route path="/forecast" element={<ForecastPage />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/home" replace />} />
    </Routes>
  );
}
