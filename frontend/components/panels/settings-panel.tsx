"use client";

import { DEFAULT_SETTINGS, useChatStore } from "@/components/chat-store";

export function SettingsPanel() {
  const { settings, setSettings, info } = useChatStore();

  return (
    <div className="h-full space-y-6 overflow-y-auto bg-neutral-950 p-4 text-sm text-neutral-200">
      <section className="space-y-4">
        <h2 className="text-xs font-semibold text-neutral-400">Generation</h2>

        <Slider
          label="Reply length"
          value={settings.chars}
          display={`${settings.chars} characters`}
          min={20}
          max={2000}
          step={10}
          onChange={(chars) => setSettings({ ...settings, chars })}
          hint="How many characters the model writes per reply."
        />

        <Slider
          label="Temperature"
          value={settings.temperature}
          display={settings.temperature.toFixed(2)}
          min={0.1}
          max={2}
          step={0.05}
          onChange={(temperature) => setSettings({ ...settings, temperature })}
          hint="Lower is more predictable and repetitive. Higher is more varied, with more invented words."
        />

        <button
          onClick={() => setSettings(DEFAULT_SETTINGS)}
          className="rounded-md border border-neutral-700 px-3 py-1 text-xs hover:bg-neutral-800"
        >
          Reset to defaults
        </button>
      </section>

      <section className="space-y-2">
        <h2 className="text-xs font-semibold text-neutral-400">Model</h2>
        {info ? (
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
            <dt className="text-neutral-500">Parameters</dt>
            <dd>{info.parameters.toLocaleString()}</dd>
            {Object.entries(info.config).map(([k, v]) => (
              <Row key={k} label={k.replaceAll("_", " ")} value={v} />
            ))}
            <dt className="text-neutral-500">Runs on</dt>
            <dd>This device, in the browser</dd>
          </dl>
        ) : (
          <p className="text-xs text-neutral-500">Loading the model…</p>
        )}
      </section>

      {info && (
        <section className="space-y-2">
          <h2 className="text-xs font-semibold text-neutral-400">Characters the model knows</h2>
          <p className="break-all rounded-md bg-neutral-900 p-2 font-mono text-xs leading-relaxed">
            {info.vocab.replace("\n", "⏎")}
          </p>
          <p className="text-xs text-neutral-500">Prompts can only use these. Digits other than 3 are not included.</p>
        </section>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: number }) {
  return (
    <>
      <dt className="capitalize text-neutral-500">{label}</dt>
      <dd>{value}</dd>
    </>
  );
}

function Slider(props: {
  label: string;
  value: number;
  display: string;
  min: number;
  max: number;
  step: number;
  hint: string;
  onChange: (v: number) => void;
}) {
  return (
    <label className="block space-y-1">
      <span className="flex justify-between">
        <span>{props.label}</span>
        <span className="tabular-nums text-neutral-400">{props.display}</span>
      </span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
        className="w-full accent-neutral-200"
      />
      <span className="block text-xs text-neutral-500">{props.hint}</span>
    </label>
  );
}
