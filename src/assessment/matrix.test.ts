import assert from "node:assert/strict";
import test from "node:test";
import { resolveFrameworkDependencies } from "../runner/framework-config.js";
import { renderAssessmentProgram } from "./program-renderer.js";
import { resolveVariants, type AssessmentTargetConfig } from "./matrix.js";

const target: AssessmentTargetConfig = {
	platform: "node",
	category: "llm",
	framework: "openai",
	frameworkVersions: ["1.0.0"],
	sentryVersions: ["latest"],
	streamingMode: "both",
	options: { apiStyle: ["chat", "responses"] },
};

test("PII off is opt-in for Node OpenAI and preserves call modes", () => {
	const defaults = resolveVariants(target);
	const privateVariants = resolveVariants(target, { pii: "off" });
	assert.equal(privateVariants.length, defaults.length);
	for (const [index, variant] of privateVariants.entries()) {
		const original = renderAssessmentProgram(target, defaults[index]);
		assert.match(original.contents, /sendDefaultPii: true/);
		assert.doesNotMatch(defaults[index].id, /option\.pii/);
		const rendered = renderAssessmentProgram(target, variant);
		assert.match(variant.id, /option\.pii=off/);
		assert.match(rendered.contents, /sendDefaultPii: false/);
		assert.deepEqual(rendered.probeCallModes, original.probeCallModes);
	}
	const other = { ...target, framework: "anthropic" };
	assert.deepEqual(
		resolveVariants(other, { pii: "off" }),
		resolveVariants(other),
	);
});

test("streaming and blocking do not create separate variants", () => {
	const variants = resolveVariants(target);
	assert.equal(variants.length, 2);
	assert.ok(variants.every((variant) => !variant.id.includes("streaming=")));
});

test("one assessment program runs equivalent calls in streaming and blocking modes", () => {
	const [variant] = resolveVariants(target);
	const rendered = renderAssessmentProgram(target, variant);
	assert.match(rendered.contents, /"streaming":\s*true/);
	assert.match(rendered.contents, /"streaming":\s*false/);
	assert.match(
		rendered.contents,
		/"assessmentCallId":\s*"llm\.baseline:blocking:0"/,
	);
	assert.match(rendered.contents, /"assessmentCallMode":\s*"streaming"/);
	assert.match(
		rendered.contents,
		/await runAssessmentCall\(probe, request, async \(\) =>/,
	);
	assert.deepEqual(rendered.probeCallModes["llm.baseline"], [
		"blocking",
		"streaming",
	]);
	const baseline = rendered.contents.match(
		/"id": "llm\.baseline"[\s\S]*?(?="id": "llm\.multi_turn")/,
	)?.[0];
	assert.ok(baseline);
	assert.equal((baseline.match(/"streaming": false/g) ?? []).length, 1);
	assert.equal((baseline.match(/"streaming": true/g) ?? []).length, 1);
});

test("request model overrides preserve the intentional provider error", () => {
	const overrideTarget: AssessmentTargetConfig = {
		...target,
		modelOverrides: { request: "provider-valid-model" },
	};
	const [variant] = resolveVariants(overrideTarget);
	const rendered = renderAssessmentProgram(overrideTarget, variant);
	const baseline = rendered.contents.match(
		/"id": "llm\.baseline"[\s\S]*?(?="id": "llm\.multi_turn")/,
	)?.[0];
	const providerError = rendered.contents.match(
		/"id": "llm\.provider_error"[\s\S]*?(?="id": "llm\.conversation")/,
	)?.[0];

	assert.ok(baseline);
	assert.match(baseline, /"model": "provider-valid-model"/);
	assert.ok(providerError);
	assert.match(providerError, /"model": "sentry-assessment-invalid-model"/);
	assert.doesNotMatch(providerError, /"model": "provider-valid-model"/);
});

test("framework versions can override companion dependency versions", () => {
	const dependencies = resolveFrameworkDependencies(
		{
			dependencies: [
				{ package: "example-sdk", version: "framework" },
				{ package: "example-provider", version: "3" },
			],
			versionOverrides: {
				"7": { dependencies: { "example-provider": "4" } },
			},
		},
		"7",
	);

	assert.deepEqual(dependencies, [
		{ package: "example-sdk", version: "framework" },
		{ package: "example-provider", version: "4" },
	]);
});

test("Vercel renders the current agent API", () => {
	const vercelTarget: AssessmentTargetConfig = {
		platform: "node",
		category: "agents",
		framework: "vercel",
		frameworkVersions: ["7"],
		sentryVersions: ["11"],
		streamingMode: "both",
		options: { agentStyle: ["class"], provider: ["openai"] },
	};
	const [variant] = resolveVariants(vercelTarget);
	const program = renderAssessmentProgram(vercelTarget, variant).contents;

	assert.match(program, /isStepCount/);
	assert.match(program, /\n\s*telemetry:/);
	assert.doesNotMatch(program, /experimental_telemetry/);
});

test("Cloudflare LangGraph uses explicit edge instrumentation", () => {
	const langGraphTarget: AssessmentTargetConfig = {
		platform: "cloudflare",
		category: "agents",
		framework: "langgraph",
		frameworkVersions: ["1"],
		sentryVersions: ["11"],
		streamingMode: "both",
		options: { provider: ["openai"] },
	};
	const [variant] = resolveVariants(langGraphTarget);
	const program = renderAssessmentProgram(langGraphTarget, variant).contents;

	assert.match(
		program,
		/const \{ createReactAgent: originalCreateReactAgent \} = await import/,
	);
	assert.match(
		program,
		/Sentry\.instrumentCreateReactAgent\(originalCreateReactAgent, \{[\s\S]*?recordInputs: true,[\s\S]*?recordOutputs: true/,
	);
});

test("Next.js always enables Vercel experimental telemetry", () => {
	const vercelTarget: AssessmentTargetConfig = {
		platform: "nextjs",
		category: "agents",
		framework: "vercel",
		frameworkVersions: ["7"],
		sentryVersions: ["11"],
		streamingMode: "both",
		options: { agentStyle: ["class"], provider: ["openai"] },
	};
	const [variant] = resolveVariants(vercelTarget);
	const program = renderAssessmentProgram(vercelTarget, variant).contents;

	assert.match(program, /experimental_telemetry/);
	assert.doesNotMatch(program, /\n\s*telemetry:/);
});
