// What the chat does with each kind of message (Razeen, 2026-12-11), for the Worker and the eval's --chat runs:
// questions about the site, greetings and thanks get a fixed reply, and off-topic messages the off-topic reply, all
// without Claude. Everything else goes to Claude, and when Claude declines it, a request of Razeen gets his contact line.
import { CONTACT_REPLY, GREETING_REPLY, OFF_TOPIC_REPLY, SITE_REPLY, THANKS_REPLY } from './chat-config.ts';
import { GATE, type GateResult } from './gate.ts';

export interface Reply {
  kind: 'answer' | 'off_topic';
  text: string;
}

/** The reply for this kind of message, or undefined when it goes to Claude. */
export function fixedReply(verdict: GateResult['verdict']): Reply | undefined {
  if (verdict === 'off') return { kind: 'off_topic', text: OFF_TOPIC_REPLY };
  if (verdict === 'site') return { kind: 'answer', text: SITE_REPLY };
  if (verdict === 'greeting') return { kind: 'answer', text: GREETING_REPLY };
  if (verdict === 'thanks') return { kind: 'answer', text: THANKS_REPLY };
  return undefined;
}

/**
 * What to show when Claude finds the message off-topic. A request of Razeen, such as reviewing the visitor's résumé,
 * gets his contact line, even when another kind scored higher: "Is he open to speaking at our meetup?" scored career
 * 0.92 and request 0.94, a few hundredths either way.
 */
export function declinedReply(gate: GateResult): Reply {
  return (gate.scores?.request ?? 0) >= GATE.threshold ? { kind: 'answer', text: CONTACT_REPLY } : { kind: 'off_topic', text: OFF_TOPIC_REPLY };
}
