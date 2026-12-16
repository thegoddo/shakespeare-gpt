"use client";

import { ComposerPrimitive, MessagePartPrimitive, MessagePrimitive, ThreadPrimitive } from "@assistant-ui/react";
import Image from "next/image";
import { useChatStore } from "@/components/chat-store";

export function ChatPanel() {
  const { error, dismissError } = useChatStore();

  return (
    <ThreadPrimitive.Root className="flex h-full flex-col bg-neutral-950 text-neutral-100">
      <ThreadPrimitive.Viewport className="flex flex-1 flex-col overflow-y-auto px-4 pt-6">
        <ThreadPrimitive.Empty>
          <div className="m-auto max-w-sm text-center text-sm text-neutral-400">
            <Image
              src="/icons/logo-96.png"
              alt=""
              width={64}
              height={64}
              priority
              className="mx-auto mb-3 rounded-full ring-1 ring-neutral-700"
            />
            <p className="font-serif text-lg text-neutral-200">Shakespeare GPT</p>
            <p className="mt-2">
              Type the start of a passage, such as <span className="font-mono">ROMEO:</span>, and the
              model continues it. It writes in Shakespeare&apos;s style but doesn&apos;t answer questions.
            </p>
          </div>
        </ThreadPrimitive.Empty>

        <div className="mx-auto w-full max-w-3xl">
          <ThreadPrimitive.Messages>
            {({ message }) => (message.role === "user" ? <UserMessage /> : <AssistantMessage />)}
          </ThreadPrimitive.Messages>
        </div>

        <ThreadPrimitive.ViewportFooter className="sticky bottom-0 mx-auto mt-auto w-full max-w-3xl bg-neutral-950 pb-4 pt-2">
          {error && (
            <div
              role="alert"
              className="mb-2 flex items-start justify-between gap-3 rounded-md border border-red-900 bg-red-950/60 px-3 py-2 text-sm text-red-200"
            >
              <span>{error}</span>
              <button onClick={dismissError} className="text-red-300 hover:text-red-100" aria-label="Dismiss">
                ×
              </button>
            </div>
          )}
          <Composer />
        </ThreadPrimitive.ViewportFooter>
      </ThreadPrimitive.Viewport>
    </ThreadPrimitive.Root>
  );
}

function UserMessage() {
  return (
    <MessagePrimitive.Root className="mb-4 flex justify-end">
      <div className="max-w-[80%] whitespace-pre-wrap rounded-lg bg-neutral-800 px-3 py-2 text-sm">
        <MessagePrimitive.Parts />
      </div>
    </MessagePrimitive.Root>
  );
}

// Reply text exactly as generated. Smoothing is off: the model already streams one character at
// a time, and assistant-ui's smoothing only advances on animation frames, which browsers pause in
// background tabs. With it on, a reply could stop part-way on screen though the full text arrived.
function ReplyText() {
  return (
    <>
      <MessagePartPrimitive.Text smooth={false} />
      <MessagePartPrimitive.InProgress>
        <span className="font-sans text-neutral-500"> ●</span>
      </MessagePartPrimitive.InProgress>
    </>
  );
}

function AssistantMessage() {
  return (
    <MessagePrimitive.Root className="mb-6">
      <div className="whitespace-pre-wrap font-serif text-[15px] leading-relaxed text-neutral-200">
        <MessagePrimitive.Parts components={{ Text: ReplyText }} />
      </div>
    </MessagePrimitive.Root>
  );
}

function Composer() {
  return (
    <ComposerPrimitive.Root className="flex items-end gap-2 rounded-lg border border-neutral-700 bg-neutral-900 p-2 focus-within:border-neutral-500">
      <ComposerPrimitive.Input
        rows={1}
        autoFocus
        placeholder="Start a passage, e.g. ROMEO:"
        className="max-h-40 flex-1 resize-none bg-transparent px-2 py-1.5 text-sm outline-none placeholder:text-neutral-500"
      />
      <ThreadPrimitive.If running={false}>
        <ComposerPrimitive.Send className="rounded-md bg-neutral-100 px-3 py-1.5 text-sm font-medium text-neutral-900 hover:bg-white disabled:opacity-40">
          Send
        </ComposerPrimitive.Send>
      </ThreadPrimitive.If>
      <ThreadPrimitive.If running>
        <ComposerPrimitive.Cancel className="rounded-md border border-neutral-600 px-3 py-1.5 text-sm hover:bg-neutral-800">
          Stop
        </ComposerPrimitive.Cancel>
      </ThreadPrimitive.If>
    </ComposerPrimitive.Root>
  );
}
