import type {
  AnalyticsDataSource,
  AuthUser,
  Camera,
  EventReview,
  ModuleId,
  ModuleMeta,
  RulesConfig,
  SavedPlan,
  SavedReport,
  StaffMember,
  Venue,
  VenueId,
  VenueScope,
  VideoScenario,
} from "@/shared/api/contracts";
import { readStorage, removeStorage, writeStorage } from "@/shared/lib/storage";
import {
  AUTH_PRESETS,
  CAMERAS,
  DEFAULT_RULES,
  MODULES,
  STAFF_MEMBERS,
  VENUES,
  getScopeVenueIds,
} from "@/shared/mocks/directory";
import { CCTV_RESTAURANT_DEMO_SCENARIO } from "@/shared/mocks/scenarios/cctvRestaurantDemo";
import { WAITER_LIFECYCLE_SCENARIO } from "@/shared/mocks/scenarios/waiterLifecycle";

const SCENARIOS_BY_VENUE: Record<VenueId, VideoScenario> = {
  pat: CCTV_RESTAURANT_DEMO_SCENARIO,
  pok: WAITER_LIFECYCLE_SCENARIO,
};

export class MockDataSource implements AnalyticsDataSource {
  readonly mode = "mock" as const;

  getAuthPresets(): AuthUser[] {
    return AUTH_PRESETS;
  }

  getStoredSession(): AuthUser | null {
    return readStorage<AuthUser | null>("auth", null);
  }

  loginWithCredentials(email: string, _password: string): AuthUser {
    const normalized = email.trim().toLowerCase();
    const matched =
      AUTH_PRESETS.find((u) => u.email.toLowerCase() === normalized) ?? {
        ...AUTH_PRESETS[0],
        email: email.trim() || AUTH_PRESETS[0].email,
      };
    writeStorage("auth", matched);
    return matched;
  }

  loginAsPreset(userId: string): AuthUser {
    const user = AUTH_PRESETS.find((u) => u.id === userId) ?? AUTH_PRESETS[0];
    writeStorage("auth", user);
    return user;
  }

  logout(): void {
    removeStorage("auth");
  }

  getModules(): Record<ModuleId, ModuleMeta> {
    return MODULES;
  }

  getVenues(): Venue[] {
    return VENUES;
  }

  getCameras(venueScope: VenueScope, moduleId?: ModuleId): Camera[] {
    const ids = getScopeVenueIds(venueScope);
    return CAMERAS.filter(
      (c) => ids.includes(c.venueId) && (!moduleId || c.modules.includes(moduleId))
    );
  }

  getScenarioByVenue(venueId: VenueId): VideoScenario {
    return SCENARIOS_BY_VENUE[venueId];
  }

  getStaff(venueScope: VenueScope): StaffMember[] {
    const ids = getScopeVenueIds(venueScope);
    return STAFF_MEMBERS.filter((member) => ids.includes(member.venue));
  }

  getDefaultRules(): RulesConfig {
    return { ...DEFAULT_RULES };
  }

  getRules(): RulesConfig {
    return { ...DEFAULT_RULES, ...readStorage<Partial<RulesConfig>>("rules", {}) };
  }

  saveRules(rules: RulesConfig): void {
    writeStorage("rules", rules);
  }

  resetRules(): RulesConfig {
    const defaults = this.getDefaultRules();
    writeStorage("rules", defaults);
    return defaults;
  }

  getReviews(): Record<string, EventReview> {
    return readStorage<Record<string, EventReview>>("reviews", {});
  }

  saveReview(eventId: string, review: EventReview): Record<string, EventReview> {
    const updated = { ...this.getReviews(), [eventId]: review };
    writeStorage("reviews", updated);
    return updated;
  }

  getPlans(): SavedPlan[] {
    return readStorage<SavedPlan[]>("plans", []);
  }

  savePlan(plan: SavedPlan): SavedPlan[] {
    const prev = this.getPlans();
    const next = [
      plan,
      ...prev.filter((p) => p.date !== plan.date || p.venue !== plan.venue),
    ].slice(0, 20);
    writeStorage("plans", next);
    return next;
  }

  getReports(): SavedReport[] {
    return readStorage<SavedReport[]>("reports", []);
  }

  saveReport(report: SavedReport): SavedReport[] {
    const prev = this.getReports();
    const next = [report, ...prev].slice(0, 10);
    writeStorage("reports", next);
    return next;
  }
}

export const mockDataSource = new MockDataSource();
