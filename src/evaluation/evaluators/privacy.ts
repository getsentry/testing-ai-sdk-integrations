import type {
	CapturedSpan,
	Evidence,
	Observation,
} from "../../assessment/types.js";
import { isClientSpan } from "./telemetry-shared.js";

const contentAttributes = new Set([
	"gen_ai.input.messages",
	"gen_ai.output.messages",
	"gen_ai.system_instructions",
	"gen_ai.tool.call.arguments",
	"gen_ai.tool.call.result",
	// Legacy message and tool attributes.
	"gen_ai.prompt",
	"gen_ai.completion",
	"gen_ai.request.messages",
	"gen_ai.response.text",
	"gen_ai.response.tool_calls",
	"gen_ai.system.message",
	"gen_ai.tool.input",
	"gen_ai.tool.message",
	"gen_ai.tool.output",
	"ai.input_messages",
	"ai.texts",
	"ai.preamble",
	"ai.responses",
	"ai.tool_calls",
	"ai.function_call",
]);

/** Check all spans, including unassigned spans, before copying evidence into reports. */
export function evaluatePrivacy(variantId: string, spans: CapturedSpan[]) {
	const evidence: Evidence[] = [];
	const sanitized = spans.map((span) => {
		const copy = { ...span };
		for (const field of ["data", "tags"] as const) {
			const attributes = span[field];
			if (!attributes) continue;
			const safe = { ...attributes };
			for (const attribute of Object.keys(attributes)) {
				if (!contentAttributes.has(attribute)) continue;
				evidence.push({
					spanId: span.span_id,
					traceId: span.trace_id,
					attribute,
				});
				// Keep the name available to the conventions audit.
				safe[attribute] = "[redacted]";
			}
			copy[field] = safe;
		}
		return copy;
	});
	const observation: Observation = {
		observationId: "privacy.content",
		capability: "privacy.content",
		state: evidence.length
			? "malformed"
			: sanitized.some(isClientSpan)
				? "healthy"
				: "blocked",
		probeId: "variant",
		variantId,
		evidence,
	};
	return { spans: sanitized, observation };
}
