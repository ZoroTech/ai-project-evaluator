/**
 * Demo Mode switch.
 *
 * Demo Mode is ON by default so the app runs fully without a backend.
 * To switch to the live FastAPI backend later, set VITE_DEMO_MODE=false
 * in frontend/.env (or the hosting dashboard) and rebuild — no page code
 * changes are needed, because every page talks to the same api() client
 * and the client routes to either fetch() or the demo router.
 */
export const DEMO_MODE: boolean =
  (import.meta.env.VITE_DEMO_MODE as string | undefined) !== "false";

export const DEMO_STORAGE_KEY = "ape_demo_state_v1";
