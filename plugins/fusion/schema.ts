// Lightweight JSON Schema extractor and validator for Code Mode subagent outputs.

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export function extractJsonValue(
	text: string,
): { readonly ok: true; readonly value: JsonValue } | { readonly ok: false; readonly error: string } {
	const trimmed = text.trim();
	if (trimmed === "") return { ok: false, error: "Response was empty; expected JSON." };

	const candidates: string[] = [trimmed];
	const fenced = trimmed.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/i);
	if (fenced?.[1] !== undefined) candidates.unshift(fenced[1].trim());

	const firstBrace = trimmed.search(/[{[]/);
	const lastBrace = Math.max(trimmed.lastIndexOf("}"), trimmed.lastIndexOf("]"));
	if (firstBrace >= 0 && lastBrace > firstBrace) {
		candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
	}

	let lastError = "Response is not valid JSON.";
	for (const candidate of candidates) {
		try {
			return { ok: true, value: JSON.parse(candidate) as JsonValue };
		} catch (error) {
			lastError = error instanceof Error ? error.message : String(error);
		}
	}
	return { ok: false, error: `Invalid JSON: ${lastError}` };
}

function matchesType(value: unknown, expected: string): boolean {
	if (expected === "null") return value === null;
	if (expected === "array") return Array.isArray(value);
	if (expected === "object") return typeof value === "object" && value !== null && !Array.isArray(value);
	if (expected === "integer") return typeof value === "number" && Number.isInteger(value);
	if (expected === "number") return typeof value === "number" && Number.isFinite(value);
	if (expected === "string") return typeof value === "string";
	if (expected === "boolean") return typeof value === "boolean";
	return true;
}

function deepEqual(a: unknown, b: unknown): boolean {
	if (Object.is(a, b)) return true;
	if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") return false;
	if (Array.isArray(a) || Array.isArray(b)) {
		return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => deepEqual(v, b[i]));
	}
	const aRec = a as Record<string, unknown>;
	const bRec = b as Record<string, unknown>;
	const aKeys = Object.keys(aRec);
	const bKeys = Object.keys(bRec);
	return (
		aKeys.length === bKeys.length && aKeys.every((key) => Object.hasOwn(bRec, key) && deepEqual(aRec[key], bRec[key]))
	);
}

/** Validates `value` against a JSON Schema subset and returns human-readable errors (empty when valid). */
export function validateJsonSchema(value: unknown, schema: Record<string, unknown>, path = "$"): string[] {
	if (schema === null || typeof schema !== "object" || Array.isArray(schema)) return [];
	const errors: string[] = [];

	if ("const" in schema && !deepEqual(value, schema.const)) {
		errors.push(`${path}: expected ${JSON.stringify(schema.const)}`);
		return errors;
	}

	if (Array.isArray(schema.enum) && !schema.enum.some((item) => deepEqual(value, item))) {
		errors.push(`${path}: must be one of ${schema.enum.map((v) => JSON.stringify(v)).join(", ")}`);
		return errors;
	}

	if (Array.isArray(schema.allOf)) {
		for (const branch of schema.allOf) {
			if (typeof branch === "object" && branch !== null && !Array.isArray(branch)) {
				errors.push(...validateJsonSchema(value, branch as Record<string, unknown>, path));
				if (errors.length >= 10) return errors.slice(0, 10);
			}
		}
	}

	if (Array.isArray(schema.anyOf)) {
		const ok = schema.anyOf.some(
			(branch) =>
				typeof branch === "object" &&
				branch !== null &&
				validateJsonSchema(value, branch as Record<string, unknown>, path).length === 0,
		);
		if (!ok) {
			errors.push(`${path}: did not match any allowed schema in anyOf`);
			return errors;
		}
	}

	if (Array.isArray(schema.oneOf)) {
		const matches = schema.oneOf.filter(
			(branch) =>
				typeof branch === "object" &&
				branch !== null &&
				validateJsonSchema(value, branch as Record<string, unknown>, path).length === 0,
		).length;
		if (matches !== 1) {
			errors.push(`${path}: expected exactly one schema in oneOf to match (matched ${matches})`);
			return errors;
		}
	}

	if (typeof schema.type === "string") {
		if (!matchesType(value, schema.type)) {
			errors.push(`${path}: expected type ${schema.type}`);
			return errors;
		}
	} else if (Array.isArray(schema.type)) {
		const types = schema.type.filter((item): item is string => typeof item === "string");
		if (types.length > 0 && !types.some((type) => matchesType(value, type))) {
			errors.push(`${path}: expected type ${types.join(" | ")}`);
			return errors;
		}
	}

	if (typeof value === "string") {
		if (typeof schema.minLength === "number" && value.length < schema.minLength) {
			errors.push(`${path}: string length ${value.length} < minLength ${schema.minLength}`);
		}
		if (typeof schema.maxLength === "number" && value.length > schema.maxLength) {
			errors.push(`${path}: string length ${value.length} > maxLength ${schema.maxLength}`);
		}
		if (typeof schema.pattern === "string") {
			try {
				if (!new RegExp(schema.pattern).test(value)) {
					errors.push(`${path}: string does not match pattern ${schema.pattern}`);
				}
			} catch {
				// Ignore invalid regex patterns supplied in schema.
			}
		}
	}

	if (typeof value === "number") {
		if (typeof schema.minimum === "number" && value < schema.minimum) {
			errors.push(`${path}: ${value} < minimum ${schema.minimum}`);
		}
		if (typeof schema.maximum === "number" && value > schema.maximum) {
			errors.push(`${path}: ${value} > maximum ${schema.maximum}`);
		}
	}

	if (Array.isArray(value)) {
		if (typeof schema.minItems === "number" && value.length < schema.minItems) {
			errors.push(`${path}: array length ${value.length} < minItems ${schema.minItems}`);
		}
		if (typeof schema.maxItems === "number" && value.length > schema.maxItems) {
			errors.push(`${path}: array length ${value.length} > maxItems ${schema.maxItems}`);
		}
		if (
			schema.items !== undefined &&
			typeof schema.items === "object" &&
			schema.items !== null &&
			!Array.isArray(schema.items)
		) {
			const itemSchema = schema.items as Record<string, unknown>;
			for (let i = 0; i < value.length; i++) {
				errors.push(...validateJsonSchema(value[i], itemSchema, `${path}[${i}]`));
				if (errors.length >= 10) break;
			}
		}
	}

	if (typeof value === "object" && value !== null && !Array.isArray(value)) {
		const record = value as Record<string, unknown>;
		const properties =
			schema.properties !== undefined &&
			typeof schema.properties === "object" &&
			schema.properties !== null &&
			!Array.isArray(schema.properties)
				? (schema.properties as Record<string, Record<string, unknown>>)
				: undefined;

		if (Array.isArray(schema.required)) {
			for (const key of schema.required) {
				if (typeof key === "string" && !(key in record)) {
					errors.push(`${path}: missing required property "${key}"`);
				}
			}
		}

		if (properties !== undefined) {
			for (const [key, propSchema] of Object.entries(properties)) {
				if (key in record && propSchema !== null && typeof propSchema === "object") {
					errors.push(...validateJsonSchema(record[key], propSchema, `${path}.${key}`));
				}
			}
		}

		if (schema.additionalProperties === false && properties !== undefined) {
			for (const key of Object.keys(record)) {
				if (!(key in properties)) {
					errors.push(`${path}: unexpected property "${key}"`);
				}
			}
		} else if (
			schema.additionalProperties !== undefined &&
			typeof schema.additionalProperties === "object" &&
			schema.additionalProperties !== null &&
			!Array.isArray(schema.additionalProperties)
		) {
			const extraSchema = schema.additionalProperties as Record<string, unknown>;
			for (const key of Object.keys(record)) {
				if (properties === undefined || !(key in properties)) {
					errors.push(...validateJsonSchema(record[key], extraSchema, `${path}.${key}`));
				}
			}
		}
	}

	return errors.slice(0, 10);
}
