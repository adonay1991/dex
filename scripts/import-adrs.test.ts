import { describe, expect, test } from "bun:test";
import { adrWorkUnit, parseAdr } from "./import-adrs";

// Verbatim copy of casara `docs/adr/012-dual-auth.md`. The 18 real ADRs are written in
// Spanish (Contexto / Decisión / Evidencia / Consecuencias) with the status as a bold
// inline field, not a `## Status` section.
const SPANISH_ADR = [
  "# ADR-012: Autenticación Dual: API Keys + Supabase JWT",
  "",
  "**Estado:** Aceptado",
  "",
  "## Contexto",
  "",
  "Dos tipos distintos de clientes acceden al sistema: (1) sistemas CRM enviando leads programáticamente, y (2) operadores humanos usando el dashboard. Cada uno tiene requisitos de seguridad diferentes.",
  "",
  "## Decisión",
  "",
  "Mantener **dos sistemas de auth en paralelo**: API keys hasheadas para tráfico machine-to-machine, Supabase JWT para sesiones de usuario.",
  "",
  "## Evidencia",
  "",
  "- `apps/api/src/middleware/auth.ts`: Middleware `apiKeyAuth` — hash SHA-256 + protección contra timing-attacks (100ms mín)",
  "- `packages/auth/src/handlers/`: Handlers de login/sesión JWT basados en Supabase",
  "- Auth por API key en `/api/v1/*` (excepto `/auth/*`), auth Bearer en `/auth/*`",
  "",
  "## Consecuencias",
  "",
  "**Beneficios:**",
  "",
  "- Las API keys son simples para integración CRM (sin dance OAuth)",
  "- Keys almacenadas como hash SHA-256 (nunca en texto plano), con soporte de expiración y desactivación",
  "- Resistente a timing-attacks: siempre hashea + siempre consulta DB independientemente de la validez de la key",
  "- Supabase JWT proporciona gestión de sesiones para el dashboard con refresh automático",
  "",
  "**Capas de seguridad:**",
  "",
  "- Rate limiting: 100 req/min global, 5 req/min auth, 60 req/min ingesta por key",
  "- Headers de seguridad OWASP (HSTS, no-sniff, frame-deny, CSP)",
  "- Límites de tamaño de body (1MB global, 100KB ingesta)",
  "- Sanitización de errores (elimina stack traces en producción)",
  "- Allowlist CORS por entorno",
  "",
  "**Tradeoffs:**",
  "",
  "- Dos sistemas de auth para mantener y razonar sobre",
  "- Las rutas internas usan un tercer mecanismo (`X-Internal-Key` para service binding scheduler→API)",
].join("\n");

const MADR_ADR = [
  "# ADR-042: Adopt Zod v4",
  "",
  "## Status",
  "",
  "Proposed",
  "",
  "## Context and Problem Statement",
  "",
  "Validation schemas drifted between packages.",
  "",
  "## Decision Outcome",
  "",
  "We adopt Zod v4 across every package.",
  "",
  "## Consequences",
  "",
  "One shared dependency to upgrade in lockstep.",
].join("\n");

// Trimmed from casara `docs/adr/README.md` — an index that sits in the same directory and
// must not become a decision.
const ADR_INDEX = [
  "# Registros de Decisiones de Arquitectura (ADR)",
  "",
  "Este directorio contiene los Registros de Decisiones de Arquitectura del proyecto Casara.",
  "",
  "## Índice",
  "",
  "| ADR                         | Título                       | Estado   |",
  "| --------------------------- | ---------------------------- | -------- |",
  "| [001](./001-bun-runtime.md) | Bun como runtime             | Aceptado |",
  "",
  "## Formato ADR",
  "",
  "Cada ADR sigue esta estructura:",
  "",
  "- **Estado**: Aceptado / Sustituido / Deprecado",
].join("\n");

const FALLBACK = new Date("2026-07-25T09:30:00Z");

function spanishAdrWithStatus(status: string): string {
  return [
    "# ADR-099: Decisión de prueba",
    "",
    `**Estado:** ${status}`,
    "",
    "## Decisión",
    "",
    "Se adopta el enfoque descrito.",
  ].join("\n");
}

describe("parseAdr — Spanish ADRs", () => {
  const parsed = parseAdr(SPANISH_ADR, FALLBACK);

  test("title drops the ADR number prefix", () => {
    expect(parsed?.title).toBe("Autenticación Dual: API Keys + Supabase JWT");
  });

  test("statement comes from the Decisión section", () => {
    expect(parsed?.statement).toBe(
      "Mantener **dos sistemas de auth en paralelo**: API keys hasheadas para tráfico machine-to-machine, Supabase JWT para sesiones de usuario.",
    );
  });

  test("context carries Contexto and Consecuencias", () => {
    expect(parsed?.context).toContain("Dos tipos distintos de clientes acceden al sistema");
    expect(parsed?.context).toContain("Consequences:");
    expect(parsed?.context).toContain("Dos sistemas de auth para mantener y razonar sobre");
    // Consecuencias is the last section: the whole tail must survive.
    expect(parsed?.context).toContain("service binding scheduler→API)");
  });

  test("Evidencia is kept as the evidence excerpt", () => {
    expect(parsed?.evidence).toContain("apps/api/src/middleware/auth.ts");
    expect(parsed?.evidence).toContain("packages/auth/src/handlers/");
    // Evidencia must not leak into the decision statement or the context.
    expect(parsed?.statement).not.toContain("apps/api/src/middleware/auth.ts");
    expect(parsed?.context).not.toContain("apps/api/src/middleware/auth.ts");
  });

  test("bold inline `**Estado:** Aceptado` reads as decided", () => {
    expect(parsed?.status).toBe("decided");
    expect(parsed?.terminalNote).toBeNull();
  });

  test("no date anywhere in the file falls back to the file date", () => {
    expect(parsed?.occurredAt).toBe("2026-07-25T12:00:00Z");
  });
});

describe("parseAdr — Spanish status vocabulary", () => {
  test("Propuesto is a draft", () => {
    expect(parseAdr(spanishAdrWithStatus("Propuesto"), FALLBACK)?.status).toBe("draft");
  });

  test("Sustituido / Deprecado keep the decision but flag the chain", () => {
    for (const raw of ["Sustituido", "Deprecado", "Obsoleto", "Rechazado"]) {
      const parsed = parseAdr(spanishAdrWithStatus(raw), FALLBACK);
      expect(parsed?.status).toBe("decided");
      expect(parsed?.terminalNote).toContain(raw.toLowerCase());
    }
  });

  test("a status with trailing context still reads as accepted", () => {
    const parsed = parseAdr(spanishAdrWithStatus("Aceptado (Sprint_20, PBI #267426)"), FALLBACK);
    expect(parsed?.status).toBe("decided");
    expect(parsed?.terminalNote).toBeNull();
  });
});

describe("parseAdr — English MADR still parses", () => {
  const parsed = parseAdr(MADR_ADR, FALLBACK);

  test("title, statement and context", () => {
    expect(parsed?.title).toBe("Adopt Zod v4");
    // Guards the old `\Z` bug: the statement used to truncate at the literal "Z".
    expect(parsed?.statement).toBe("We adopt Zod v4 across every package.");
    expect(parsed?.context).toContain("Validation schemas drifted between packages.");
    expect(parsed?.context).toContain("One shared dependency to upgrade in lockstep.");
  });

  test("Proposed is a draft", () => {
    expect(parsed?.status).toBe("draft");
  });
});

describe("parseAdr — non-ADR files", () => {
  test("the ADR index has no decision and is skipped", () => {
    expect(parseAdr(ADR_INDEX, FALLBACK)).toBeNull();
  });

  test("a file without an H1 is skipped", () => {
    expect(parseAdr("## Decisión\n\nAlgo.", FALLBACK)).toBeNull();
  });
});

describe("adrWorkUnit", () => {
  test("kebab-cases the file name and prefixes it", () => {
    expect(adrWorkUnit("012-dual-auth.md")).toBe("adr-012-dual-auth");
    expect(adrWorkUnit("0003-Use Postgres.MD")).toBe("adr-0003-use-postgres");
  });

  test("drops accents instead of splitting on them", () => {
    expect(adrWorkUnit("005-Autenticación dual.md")).toBe("adr-005-autenticacion-dual");
  });

  test("always yields a slug the database accepts", () => {
    const slug = /^[a-z0-9]+(-[a-z0-9]+)*$/;
    for (const name of ["---.md", "ADR__7__  Ñandú.md", `${"x".repeat(200)}.md`]) {
      const unit = adrWorkUnit(name);
      expect(unit).toMatch(slug);
      expect(unit.length).toBeLessThanOrEqual(100);
    }
  });
});
