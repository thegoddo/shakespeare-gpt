"use client";

import {
  DockviewDefaultTab,
  DockviewReact,
  themeAbyss,
  type DockviewApi,
  type DockviewReadyEvent,
  type IDockviewPanelHeaderProps,
  type IDockviewPanelProps,
} from "dockview-react";
import "dockview-react/dist/styles/dockview.css";
import { ChatProvider } from "@/components/chat-store";
import { ChatPanel } from "@/components/panels/chat-panel";
import { HistoryPanel } from "@/components/panels/history-panel";
import { SettingsPanel } from "@/components/panels/settings-panel";

const LAYOUT_KEY = "shakespeare-gpt-layout-v1";

const components: Record<string, React.FunctionComponent<IDockviewPanelProps>> = {
  history: () => <HistoryPanel />,
  chat: () => <ChatPanel />,
  settings: () => <SettingsPanel />,
};

// The three panes can be moved and resized but not closed.
const Tab = (props: IDockviewPanelHeaderProps) => <DockviewDefaultTab {...props} hideClose />;

function defaultLayout(api: DockviewApi) {
  api.addPanel({ id: "chat", component: "chat", title: "Chat" });
  api.addPanel({
    id: "history",
    component: "history",
    title: "History",
    position: { referencePanel: "chat", direction: "left" },
    initialWidth: 240,
  });
  api.addPanel({
    id: "settings",
    component: "settings",
    title: "Settings",
    position: { referencePanel: "chat", direction: "right" },
    initialWidth: 300,
  });
}

function onReady({ api }: DockviewReadyEvent) {
  const saved = localStorage.getItem(LAYOUT_KEY);
  try {
    if (saved) api.fromJSON(JSON.parse(saved));
  } catch {
    api.clear();
  }
  if (["history", "chat", "settings"].some((id) => !api.getPanel(id))) {
    api.clear();
    defaultLayout(api);
  }
  api.onDidLayoutChange(() => localStorage.setItem(LAYOUT_KEY, JSON.stringify(api.toJSON())));
}

export default function Workbench() {
  return (
    <ChatProvider>
      <div className="h-dvh w-full">
        <DockviewReact
          components={components}
          defaultTabComponent={Tab}
          onReady={onReady}
          theme={themeAbyss}
        />
      </div>
    </ChatProvider>
  );
}
