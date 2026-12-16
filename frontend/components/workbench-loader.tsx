"use client";

import dynamic from "next/dynamic";

// Dockview measures the window and the chat store reads localStorage,
// so the workbench renders only in the browser.
const Workbench = dynamic(() => import("@/components/workbench"), {
  ssr: false,
  loading: () => <div className="h-dvh bg-neutral-950" />,
});

export function WorkbenchLoader() {
  return <Workbench />;
}
