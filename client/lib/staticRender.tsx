import { createContext, useContext, type ReactNode } from "react";

/**
 * True while pages are rendered to static HTML at build time (client/entry-server.tsx).
 * Animated elements then render in their final, visible state: crawlers and link previews never see
 * text hidden behind `opacity: 0` waiting for a scroll animation.
 */
const StaticRender = createContext(false);

export function StaticRenderProvider({ children }: { children: ReactNode }) {
  return <StaticRender.Provider value>{children}</StaticRender.Provider>;
}

export const useIsStaticRender = () => useContext(StaticRender);
