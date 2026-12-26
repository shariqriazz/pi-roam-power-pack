// HTML-to-Markdown and HTML-to-text conversion built on node-html-parser.

import { type HTMLElement, type Node, NodeType, parse } from "node-html-parser";

const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "SVG", "TEMPLATE", "IFRAME", "OBJECT", "EMBED"]);
const BLOCK_TEXT_TAGS = new Set([
	"ADDRESS",
	"ARTICLE",
	"ASIDE",
	"BLOCKQUOTE",
	"BR",
	"DD",
	"DIV",
	"DL",
	"DT",
	"FIGCAPTION",
	"FIGURE",
	"FOOTER",
	"H1",
	"H2",
	"H3",
	"H4",
	"H5",
	"H6",
	"HEADER",
	"HR",
	"LI",
	"MAIN",
	"NAV",
	"OL",
	"P",
	"PRE",
	"SECTION",
	"TABLE",
	"TD",
	"TH",
	"TR",
	"UL",
]);
const MAX_DEPTH = 128;

function resolveUrl(raw: string | undefined, baseUrl: string): string {
	if (raw === undefined || raw.trim() === "") return "";
	try {
		return new URL(raw.trim(), baseUrl).href;
	} catch {
		return raw.trim();
	}
}

function collapseInline(text: string): string {
	return text.replace(/\s+/g, " ");
}

function renderNode(node: Node, baseUrl: string, listDepth: number, depth: number): string {
	if (depth > MAX_DEPTH) return "";
	if (node.nodeType === NodeType.TEXT_NODE) return collapseInline(node.text);
	if (node.nodeType !== NodeType.ELEMENT_NODE) return "";
	const el = node as HTMLElement;
	const tag = el.tagName?.toUpperCase() ?? "";
	if (SKIP_TAGS.has(tag)) return "";

	const children = () => el.childNodes.map((child) => renderNode(child, baseUrl, listDepth, depth + 1)).join("");

	switch (tag) {
		case "H1":
		case "H2":
		case "H3":
		case "H4":
		case "H5":
		case "H6": {
			const level = Number(tag.slice(1));
			const text = children().trim();
			return text === "" ? "" : `\n\n${"#".repeat(level)} ${text}\n\n`;
		}
		case "P":
		case "SECTION":
		case "ARTICLE":
		case "HEADER":
		case "FOOTER":
		case "MAIN": {
			const text = children().trim();
			return text === "" ? "" : `\n\n${text}\n\n`;
		}
		case "BR":
			return "  \n";
		case "HR":
			return "\n\n---\n\n";
		case "STRONG":
		case "B": {
			const text = children().trim();
			return text === "" ? "" : `**${text}**`;
		}
		case "EM":
		case "I": {
			const text = children().trim();
			return text === "" ? "" : `*${text}*`;
		}
		case "DEL":
		case "S": {
			const text = children().trim();
			return text === "" ? "" : `~~${text}~~`;
		}
		case "CODE": {
			const parentTag =
				el.parentNode instanceof Object && "tagName" in el.parentNode ? String(el.parentNode.tagName) : "";
			if (parentTag.toUpperCase() === "PRE") return el.text;
			const code = el.text.replace(/\s+/g, " ").trim();
			if (code === "") return "";
			const fence = code.includes("`") ? "``" : "`";
			return `${fence}${code}${fence}`;
		}
		case "PRE": {
			// node-html-parser treats <pre> inner content as raw text, so parse innerHTML once to extract nested <code>.
			const parsedInner = parse(el.innerHTML, { comment: false });
			const codeEl = parsedInner.querySelector("code");
			const classAttr = codeEl?.getAttribute("class") ?? el.getAttribute("class") ?? "";
			const langMatch = /(?:language|lang)-([a-z0-9_+-]+)/i.exec(classAttr);
			const lang = langMatch?.[1] ?? "";
			const raw = (codeEl ?? parsedInner).text.replace(/^\n+|\n+$/g, "");
			return `\n\n\`\`\`${lang}\n${raw}\n\`\`\`\n\n`;
		}
		case "BLOCKQUOTE": {
			const inner = children().trim();
			if (inner === "") return "";
			const quoted = inner
				.split("\n")
				.map((line) => `> ${line}`)
				.join("\n");
			return `\n\n${quoted}\n\n`;
		}
		case "A": {
			const href = resolveUrl(el.getAttribute("href"), baseUrl);
			const label = children().trim();
			if (href === "" || href.startsWith("javascript:")) return label;
			return label === "" ? href : `[${label}](${href})`;
		}
		case "IMG": {
			const src = resolveUrl(el.getAttribute("src"), baseUrl);
			if (src === "") return "";
			const alt = (el.getAttribute("alt") ?? "").replace(/\s+/g, " ").trim();
			return `![${alt}](${src})`;
		}
		case "UL":
		case "OL": {
			const ordered = tag === "OL";
			let index = 1;
			const lines: string[] = [];
			const indent = "  ".repeat(listDepth);
			for (const child of el.childNodes) {
				if (child.nodeType !== NodeType.ELEMENT_NODE) continue;
				const item = child as HTMLElement;
				if (item.tagName?.toUpperCase() !== "LI") continue;
				const content = item.childNodes
					.map((nested) => renderNode(nested, baseUrl, listDepth + 1, depth + 2))
					.join("")
					.trim()
					.replace(/\n{2,}/g, `\n${indent}  `);
				if (content === "") continue;
				const marker = ordered ? `${index++}.` : "-";
				lines.push(`${indent}${marker} ${content}`);
			}
			return lines.length === 0 ? "" : `\n\n${lines.join("\n")}\n\n`;
		}
		case "TABLE":
			return renderTable(el, baseUrl, depth + 1);
		default:
			return children();
	}
}

function renderTable(table: HTMLElement, baseUrl: string, depth: number): string {
	const rows: string[][] = [];
	for (const tr of table.querySelectorAll("tr")) {
		const cells = tr.childNodes
			.filter((n): n is HTMLElement => n.nodeType === NodeType.ELEMENT_NODE)
			.filter((cell) => {
				const tag = cell.tagName?.toUpperCase();
				return tag === "TH" || tag === "TD";
			})
			.map((cell) =>
				renderNode(cell, baseUrl, 0, depth + 1)
					.replace(/\n+/g, " ")
					.replace(/\|/g, "\\|")
					.trim(),
			);
		if (cells.length > 0) rows.push(cells);
	}
	if (rows.length === 0) return "";
	// Loop instead of `Math.max(...rows.map(...))` to avoid argument-list stack overflow on large tables.
	let width = 0;
	for (const row of rows) {
		if (row.length > width) width = row.length;
	}
	const pad = (row: string[]) => Array.from({ length: width }, (_, i) => row[i] ?? "");
	const header = pad(rows[0]!);
	const sep = Array.from({ length: width }, () => "---");
	const body = rows.slice(1).map(pad);
	const lines = [
		`| ${header.join(" | ")} |`,
		`| ${sep.join(" | ")} |`,
		...body.map((row) => `| ${row.join(" | ")} |`),
	];
	return `\n\n${lines.join("\n")}\n\n`;
}

function renderPlainText(node: Node, depth: number): string {
	if (depth > MAX_DEPTH) return "";
	if (node.nodeType === NodeType.TEXT_NODE) return collapseInline(node.text);
	if (node.nodeType !== NodeType.ELEMENT_NODE) return "";
	const el = node as HTMLElement;
	const tag = el.tagName?.toUpperCase() ?? "";
	if (SKIP_TAGS.has(tag)) return "";
	if (tag === "BR") return "\n";
	const inner = el.childNodes.map((child) => renderPlainText(child, depth + 1)).join("");
	if (BLOCK_TEXT_TAGS.has(tag)) {
		const trimmed = inner.trim();
		return trimmed === "" ? "" : `\n${trimmed}\n`;
	}
	return inner;
}

/** Converts HTML into readable Markdown with links and images resolved against `baseUrl`. */
export function htmlToMarkdown(html: string, baseUrl: string): string {
	const root = parse(html, { comment: false });
	const main = root.querySelector("main");
	const articles = main === null ? root.querySelectorAll("article") : [];
	// Fall back to <body> when multiple <article> elements exist so index/blog pages don't drop posts.
	const target = main ?? (articles.length === 1 ? articles[0] : undefined) ?? root.querySelector("body") ?? root;
	const raw = renderNode(target, baseUrl, 0, 0);
	return raw
		.replace(/[ \t]+\n/g, "\n")
		.replace(/\n[ \t]+\n/g, "\n\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

/** Extracts plain text from HTML, stripping scripts, styles, and non-content elements while preserving block boundaries. */
export function htmlToText(html: string): string {
	const root = parse(html, { comment: false });
	const target = root.querySelector("body") ?? root;
	return renderPlainText(target, 0)
		.replace(/[ \t]+\n/g, "\n")
		.replace(/\n[ \t]+/g, "\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}
