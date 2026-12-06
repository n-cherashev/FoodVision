import type { ComponentType } from "react";
import type { ModuleId } from "@/shared/api/contracts";
import { useAppData } from "@/app/providers/DataProvider";
import { useRouter } from "@/app/router/RouterContext";
import { CameraChooserPage } from "@/pages/CameraChooserPage";
import { TablesPage } from "@/pages/TablesPage";
import { ServicePage } from "@/pages/ServicePage";
import { OccupancyPage } from "@/pages/OccupancyPage";
import { StaffPage } from "@/pages/StaffPage";

type EntryModuleId = ModuleId | "staff";

const MODULE_COMPONENTS: Record<EntryModuleId, ComponentType> = {
  tables: TablesPage,
  service: ServicePage,
  occupancy: OccupancyPage,
  staff: StaffPage,
};

export function ModuleEntryPage({ moduleId }: { moduleId: EntryModuleId }) {
  const { params, restaurant } = useRouter();
  const { cameras } = useAppData();

  const camId = params.get("camera");
  const hasSelectedCamera =
    Boolean(camId) &&
    restaurant !== "all" &&
    cameras.some(
      (c) =>
        c.id === camId &&
        (moduleId === "staff" || c.modules.includes(moduleId))
    );

  if (!hasSelectedCamera) {
    return <CameraChooserPage moduleId={moduleId} />;
  }

  const ActiveModulePage = MODULE_COMPONENTS[moduleId];
  return <ActiveModulePage />;
}
