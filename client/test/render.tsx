import type { ReactElement } from "react";
import { render } from "@testing-library/react";
import { Provider } from "react-redux";
import { HelmetProvider } from "react-helmet-async";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { MotionConfig } from "framer-motion";
import { makeStore, type RootState } from "@/store";

/** Render with a fresh store + router + helmet. `path` is the route pattern, `url` the current URL. */
export function renderApp(ui: ReactElement, opts: { url?: string; path?: string; state?: Partial<RootState>; extraRoutes?: ReactElement } = {}) {
  const store = makeStore(opts.state);
  const utils = render(
    <Provider store={store}>
      <HelmetProvider>
        <MotionConfig reducedMotion="always">
          <MemoryRouter initialEntries={[opts.url ?? "/"]}>
            <Routes>
              <Route path={opts.path ?? "*"} element={ui} />
              {opts.extraRoutes}
            </Routes>
          </MemoryRouter>
        </MotionConfig>
      </HelmetProvider>
    </Provider>,
  );
  return { store, ...utils };
}
