import { EANode, GraphStoreAdapter } from "../types/coreTypes";
import { SqlDatabase } from "../db/database";
import { createPortfolioRepo } from "../db/repos/portfolioRepo";
import { breakQualitySealInDb } from "./sealEngine";
import {
  buildAppVersionBindingRecord,
  buildComponentVersionRecord,
  classifyEolDateRisk,
  lookupOfflineEolCycle,
  TechnicalLifecycleRiskLevel
} from "./lifecycleEngine";
import { buildStructuralProposalsBatch, submitStructuralProposalsBatchInDb } from "./proposalsEngine";

export interface ManifestArtifactInput {
  fileName: string;
  content: string;
  sourceRef?: string;
}

export interface CloudRuntimeSpecInput {
  provider?: "AzureResourceGraph" | "GcpCloudRun" | "AwsEks" | string;
  resourceId?: string;
  linuxFxVersion?: string;
  containerImage?: string;
  databaseEngine?: string;
  databaseVersion?: string;
  runtimeVersion?: string;
}

export interface ExtractedTechnologyVersion {
  productSlug: string;
  displayName: string;
  versionCycle: string;
  fullVersion: string;
  sourceFile: string;
  sourceRef: string;
  confidence: "High" | "Medium";
  eolDate?: string;
  lts?: boolean;
  riskLevel: TechnicalLifecycleRiskLevel;
  matchedComponentId?: string;
  matchedComponentName?: string;
}

export interface VersionScanReport {
  dryRun: boolean;
  scannedAt: string;
  targetObjectId: string;
  targetObjectName: string;
  extractedCount: number;
  extracted: ExtractedTechnologyVersion[];
  boundVersionsCount: number;
  sealBroken: boolean;
  sealBreakReason?: string;
  proposalsCreatedCount: number;
  proposalsBatchId?: string | null;
}

export const SAMPLE_MANIFEST_PRESETS: Record<
  string,
  { label: string; targetObjectId: string; artifacts: ManifestArtifactInput[]; cloudRuntime?: CloudRuntimeSpecInput }
> = {
  node_docker_legacy: {
    label: "Node.js + PostgreSQL (package.json & Dockerfile med EOL Node 18)",
    targetObjectId: "app-0",
    artifacts: [
      {
        fileName: "package.json",
        sourceRef: "git://example-org/customer-web-portal/package.json@main",
        content: JSON.stringify(
          {
            name: "customer-web-portal",
            engines: { node: "18.20.5" },
            dependencies: {
              react: "^19.0.0",
              pg: "^8.13.1"
            }
          },
          null,
          2
        )
      },
      {
        fileName: "Dockerfile",
        sourceRef: "git://example-org/customer-web-portal/Dockerfile@main",
        content: "FROM node:18.20-alpine AS runtime\nWORKDIR /app\nCOPY . .\nCMD [\"node\", \"dist/server.js\"]"
      }
    ]
  },
  dotnet_csproj: {
    label: ".NET + PostgreSQL (.csproj + Azure Resource Graph)",
    targetObjectId: "app-1",
    artifacts: [
      {
        fileName: "MobileBff.csproj",
        sourceRef: "git://example-org/mobile-client-app/MobileBff.csproj@main",
        content: `<Project Sdk="Microsoft.NET.Sdk.Web">
  <PropertyGroup>
    <TargetFramework>net8.0</TargetFramework>
  </PropertyGroup>
  <ItemGroup>
    <PackageReference Include="Npgsql.EntityFrameworkCore.PostgreSQL" Version="8.0.10" />
  </ItemGroup>
</Project>`
      }
    ],
    cloudRuntime: {
      provider: "AzureResourceGraph",
      resourceId: "/subscriptions/sub-01/resourceGroups/rg-mobile/providers/Microsoft.DBforPostgreSQL/flexibleServers/pg-mobile",
      databaseEngine: "postgresql",
      databaseVersion: "16.6"
    }
  },
  java_pom: {
    label: "Java + Spring Boot + Kafka (pom.xml)",
    targetObjectId: "app-5",
    artifacts: [
      {
        fileName: "pom.xml",
        sourceRef: "git://example-org/logistics-api-router/pom.xml@main",
        content: `<project>
  <parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>3.4.1</version>
  </parent>
  <properties>
    <java.version>21</java.version>
  </properties>
  <dependencies>
    <dependency>
      <groupId>org.apache.kafka</groupId>
      <artifactId>kafka-clients</artifactId>
      <version>3.6.2</version>
    </dependency>
  </dependencies>
</project>`
      }
    ]
  },
  openstack_vm_python: {
    label: "Python + PostgreSQL (OpenStack VM / requirements.txt)",
    targetObjectId: "app-5",
    artifacts: [
      {
        fileName: "requirements.txt",
        sourceRef: "git://example-org/logistics-api-router/requirements.txt@main",
        content: "fastapi==0.115.0\npsycopg[binary]==3.2.3\npython-requires==3.12.8"
      }
    ],
    cloudRuntime: {
      provider: "OpenStackNova",
      resourceId: "openstack://region-se-1/projects/logistics/instances/vm-router-01",
      runtimeVersion: "python 3.12.8",
      databaseEngine: "postgresql",
      databaseVersion: "16.6"
    }
  }
};

function cleanSemver(raw: string): { cycle: string; full: string } | null {
  const cleaned = String(raw || "")
    .replace(/^[\^~>=<v\s]+/i, "")
    .trim();
  const match = cleaned.match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  if (!match) return null;
  const major = match[1];
  const minor = match[2];
  const patch = match[3];
  const full = [major, minor, patch].filter(Boolean).join(".");
  return { cycle: minor !== undefined ? `${major}.${minor}` : major, full: full || major };
}

function normalizeCycleForSlug(slug: string, rawVersion: string): { cycle: string; full: string } | null {
  const parsed = cleanSemver(rawVersion);
  if (!parsed) return null;
  const majorOnlySlugs = new Set(["nodejs", "postgresql", "java", "react"]);
  if (majorOnlySlugs.has(slug)) {
    return { cycle: parsed.cycle.split(".")[0], full: parsed.full };
  }
  return parsed;
}

export function parseManifestArtifacts(
  artifacts: ManifestArtifactInput[] = [],
  cloudRuntime?: CloudRuntimeSpecInput
): Array<{
  productSlug: string;
  displayName: string;
  versionCycle: string;
  fullVersion: string;
  sourceFile: string;
  sourceRef: string;
  confidence: "High" | "Medium";
}> {
  const found: Array<{
    productSlug: string;
    displayName: string;
    versionCycle: string;
    fullVersion: string;
    sourceFile: string;
    sourceRef: string;
    confidence: "High" | "Medium";
  }> = [];

  const pushUnique = (entry: (typeof found)[number]) => {
    const existingIdx = found.findIndex(f => f.productSlug === entry.productSlug && f.versionCycle === entry.versionCycle);
    if (existingIdx === -1) {
      found.push(entry);
    }
  };

  for (const art of artifacts) {
    const lowerName = art.fileName.toLowerCase();
    const ref = art.sourceRef || `manifest://${art.fileName}`;

    // 1. package.json
    if (lowerName.endsWith("package.json")) {
      try {
        const pkg = JSON.parse(art.content);
        if (pkg?.engines?.node) {
          const v = normalizeCycleForSlug("nodejs", String(pkg.engines.node));
          if (v) {
            pushUnique({
              productSlug: "nodejs",
              displayName: "Node.js Runtime",
              versionCycle: v.cycle,
              fullVersion: v.full,
              sourceFile: art.fileName,
              sourceRef: ref,
              confidence: "High"
            });
          }
        }
        const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
        if (deps.react) {
          const v = normalizeCycleForSlug("react", String(deps.react));
          if (v) {
            pushUnique({
              productSlug: "react",
              displayName: "React UI Framework",
              versionCycle: v.cycle,
              fullVersion: v.full,
              sourceFile: art.fileName,
              sourceRef: ref,
              confidence: "High"
            });
          }
        }
      } catch (parseErr) {
        if (parseErr instanceof SyntaxError) {
          const safeFileName = String(art.fileName || "unknown").replace(/[\r\n]/g, " ");
          console.warn("[versionDiscovery] Skipping malformed JSON artifact:", safeFileName);
        } else {
          throw parseErr;
        }
      }
    }

    // 2. .csproj / Directory.Packages.props
    if (lowerName.endsWith(".csproj") || lowerName.endsWith(".props")) {
      const tfmMatch = art.content.match(/<TargetFramework>net(\d+\.\d+)<\/TargetFramework>/i);
      if (tfmMatch) {
        pushUnique({
          productSlug: "dotnet",
          displayName: ".NET Runtime",
          versionCycle: tfmMatch[1],
          fullVersion: tfmMatch[1],
          sourceFile: art.fileName,
          sourceRef: ref,
          confidence: "High"
        });
      }
    }

    // 3. pom.xml
    if (lowerName.endsWith("pom.xml")) {
      const javaMatch =
        art.content.match(/<java\.version>\s*([^<\s]+)\s*<\/java\.version>/i) ||
        art.content.match(/<maven\.compiler\.source>\s*([^<\s]+)\s*<\/maven\.compiler\.source>/i);
      if (javaMatch) {
        const v = normalizeCycleForSlug("java", javaMatch[1]);
        if (v) {
          pushUnique({
            productSlug: "java",
            displayName: "Java JDK Runtime",
            versionCycle: v.cycle,
            fullVersion: v.full,
            sourceFile: art.fileName,
            sourceRef: ref,
            confidence: "High"
          });
        }
      }
      const sbMatch = art.content.match(/spring-boot-starter-parent[\s\S]{0,180}?<version>\s*([^<\s]+)\s*<\/version>/i);
      if (sbMatch) {
        const v = normalizeCycleForSlug("spring-boot", sbMatch[1]);
        if (v) {
          pushUnique({
            productSlug: "spring-boot",
            displayName: "Spring Boot Framework",
            versionCycle: v.cycle,
            fullVersion: v.full,
            sourceFile: art.fileName,
            sourceRef: ref,
            confidence: "High"
          });
        }
      }
      const kafkaMatch = art.content.match(/kafka-clients[\s\S]{0,160}?<version>\s*([^<\s]+)\s*<\/version>/i);
      if (kafkaMatch) {
        const v = normalizeCycleForSlug("apache-kafka", kafkaMatch[1]);
        if (v) {
          pushUnique({
            productSlug: "apache-kafka",
            displayName: "Apache Kafka Client/Broker",
            versionCycle: v.cycle,
            fullVersion: v.full,
            sourceFile: art.fileName,
            sourceRef: ref,
            confidence: "High"
          });
        }
      }
    }

    // 4. pyproject.toml / requirements.txt
    if (lowerName.endsWith("pyproject.toml") || lowerName.endsWith("requirements.txt")) {
      for (const rawLine of art.content.split("\n")) {
        const keyIdx = rawLine.toLowerCase().indexOf("requires-python");
        if (keyIdx === -1) continue;
        const afterKey = rawLine.slice(keyIdx + "requires-python".length);
        const pyMatch = afterKey.match(/^\s*=\s*["'][^\d"'\r\n]{0,12}(\d+\.\d+)/);
        if (pyMatch) {
          pushUnique({
            productSlug: "python",
            displayName: "Python Runtime",
            versionCycle: pyMatch[1],
            fullVersion: pyMatch[1],
            sourceFile: art.fileName,
            sourceRef: ref,
            confidence: "High"
          });
          break;
        }
      }
    }

    // 5. Dockerfile
    if (lowerName.includes("dockerfile")) {
      const fromLines = Array.from(art.content.matchAll(/^\s*FROM\s+([^\s:]+):([^\s]+)(?:\s+AS\s+([^\s]+))?/gim));
      // Use the final stage image (production runtime stage) if multi-stage
      const targetLines = fromLines.length > 0 ? [fromLines[fromLines.length - 1]] : [];
      for (const m of targetLines) {
        const img = m[1].toLowerCase();
        const tag = m[2];
        let slug = "";
        let label = "";
        if (img === "node" || img.endsWith("/node")) {
          slug = "nodejs";
          label = "Node.js Container Runtime";
        } else if (img === "postgres" || img.endsWith("/postgres")) {
          slug = "postgresql";
          label = "PostgreSQL Container";
        } else if (img.includes("dotnet/aspnet") || img.includes("dotnet/runtime")) {
          slug = "dotnet";
          label = ".NET Container Runtime";
        } else if (img.includes("temurin") || img.includes("openjdk")) {
          slug = "java";
          label = "Java Container Runtime";
        } else if (img === "python" || img.endsWith("/python")) {
          slug = "python";
          label = "Python Container Runtime";
        }
        if (slug) {
          const v = normalizeCycleForSlug(slug, tag);
          if (v) {
            pushUnique({
              productSlug: slug,
              displayName: label,
              versionCycle: v.cycle,
              fullVersion: v.full,
              sourceFile: art.fileName,
              sourceRef: ref,
              confidence: "High"
            });
          }
        }
      }
    }
  }

  // 6. Cloud Runtime Metadata (Azure Resource Graph / GCP Cloud Run)
  if (cloudRuntime) {
    const cloudRef = cloudRuntime.resourceId || `cloud://${cloudRuntime.provider || "runtime"}`;
    if (cloudRuntime.linuxFxVersion) {
      const parts = cloudRuntime.linuxFxVersion.split("|");
      if (parts.length === 2) {
        const key = parts[0].toUpperCase();
        const rawVer = parts[1];
        const slug = key.includes("NODE") ? "nodejs" : key.includes("DOTNET") ? "dotnet" : key.includes("PYTHON") ? "python" : key.includes("JAVA") ? "java" : "";
        if (slug) {
          const v = normalizeCycleForSlug(slug, rawVer);
          if (v) {
            pushUnique({
              productSlug: slug,
              displayName: `${slug} (Cloud Runtime)`,
              versionCycle: v.cycle,
              fullVersion: v.full,
              sourceFile: `${cloudRuntime.provider || "Cloud"} linuxFxVersion`,
              sourceRef: cloudRef,
              confidence: "High"
            });
          }
        }
      }
    }
    if (cloudRuntime.databaseEngine && cloudRuntime.databaseVersion) {
      const eng = cloudRuntime.databaseEngine.toLowerCase();
      const slug = eng.includes("postgres") ? "postgresql" : eng.includes("db2") ? "ibm-db2" : "";
      if (slug) {
        const v = normalizeCycleForSlug(slug, cloudRuntime.databaseVersion);
        if (v) {
          pushUnique({
            productSlug: slug,
            displayName: `${cloudRuntime.databaseEngine} Managed DB`,
            versionCycle: v.cycle,
            fullVersion: v.full,
            sourceFile: `${cloudRuntime.provider || "Cloud"} Managed Database`,
            sourceRef: cloudRef,
            confidence: "High"
          });
        }
      }
    }
  }

  return found;
}

export async function scanAndIngestVersions(
  store: GraphStoreAdapter,
  input: {
    targetObjectId: string;
    artifacts?: ManifestArtifactInput[];
    cloudRuntime?: CloudRuntimeSpecInput;
    dryRun?: boolean;
    sqlDb?: SqlDatabase;
  },
  refDate: Date = new Date()
): Promise<VersionScanReport> {
  const dryRun = input.dryRun !== false;
  const { nodes, edges } = await store.getGraph();
  const target = nodes.find(n => n.id === input.targetObjectId);
  if (!target) {
    throw new Error(`Målobjektet '${input.targetObjectId}' hittades inte i grafen.`);
  }

  const components = nodes.filter(n => n.type === "Komponent");
  const rawExtracted = parseManifestArtifacts(input.artifacts || [], input.cloudRuntime);

  const enriched: ExtractedTechnologyVersion[] = [];
  const proposalItems: Parameters<typeof buildStructuralProposalsBatch>[0]["items"] = [];
  let boundVersionsCount = 0;
  const expiredHits: string[] = [];

  for (const item of rawExtracted) {
    const matchedComp = components.find(
      c =>
        (c.eolProductSlug && c.eolProductSlug.toLowerCase() === item.productSlug) ||
        (c.externalKey && c.externalKey.toLowerCase().includes(item.productSlug))
    );

    const eolMeta = lookupOfflineEolCycle(item.productSlug, item.versionCycle);
    const { riskLevel } = classifyEolDateRisk(eolMeta?.eolDate, refDate);

    enriched.push({
      productSlug: item.productSlug,
      displayName: item.displayName,
      versionCycle: eolMeta?.cycle || item.versionCycle,
      fullVersion: item.fullVersion,
      sourceFile: item.sourceFile,
      sourceRef: item.sourceRef,
      confidence: item.confidence,
      eolDate: eolMeta?.eolDate,
      lts: eolMeta?.lts,
      riskLevel,
      matchedComponentId: matchedComp?.id,
      matchedComponentName: matchedComp?.name
    });

    if (riskLevel === "Utgången (EOL)") {
      expiredHits.push(`${item.displayName} ${item.fullVersion} (EOL ${eolMeta?.eolDate})`);
    }

    if (matchedComp) {
      const hasEdge = edges.some(
        e => e.sourceId === target.id && e.targetId === matchedComp.id && (e.type === "DEPENDS_ON" || e.type === "COMPOSED_OF" || e.type === "RUNS_ON_VERSION")
      );

      if (!hasEdge) {
        proposalItems.push({
          proposalKind: "NyRelation",
          confidence: 95,
          rationale: `Manifest-/molnskanner verifierade att '${target.name}' kör ${item.displayName} ${item.fullVersion} (${item.sourceFile}).`,
          sourceRef: item.sourceRef,
          edgePayload: {
            id: `edge-${target.id}-scan-${matchedComp.id}`,
            sourceId: target.id,
            targetId: matchedComp.id,
            type: "DEPENDS_ON",
            coupling: 0.2,
            kontrakt: `Verifierad version ${item.fullVersion} (${item.sourceFile})`
          }
        });
      }

      if (!dryRun) {
        if (input.sqlDb) {
          const portfolioRepo = createPortfolioRepo(input.sqlDb);
          const verRecord = buildComponentVersionRecord(
            {
              componentId: matchedComp.id,
              componentName: matchedComp.name,
              eolProductSlug: item.productSlug,
              versionCycle: eolMeta?.cycle || item.versionCycle,
              fullVersion: item.fullVersion,
              releaseDate: eolMeta?.releaseDate,
              eolDate: eolMeta?.eolDate,
              lts: eolMeta?.lts,
              source: "endoflife.date"
            }
          );
          await portfolioRepo.upsertComponentVersion(verRecord);
          await portfolioRepo.upsertReplacement(
            buildAppVersionBindingRecord(
              target.id,
              matchedComp.id,
              verRecord.id,
              `Verifierad via skanner ur ${item.sourceFile} (${item.sourceRef}) @ ${refDate.toISOString().slice(0, 10)}`
            )
          );
        }
        boundVersionsCount++;
      }
    }
  }

  let sealBroken = false;
  let sealBreakReason: string | undefined;

  if (expiredHits.length > 0 && target.confirmedAt && !target.needsReview) {
    sealBroken = true;
    sealBreakReason = `Sigill brutet av versionsskanner: Utgången version upptäckt i manifest/drift (${expiredHits.join(", ")})`;
    if (!dryRun) {
      const updatedTarget: EANode = {
        ...target,
        needsReview: true,
        needsReviewReason: sealBreakReason,
        flaggedBy: "Version Discovery Scanner",
        flaggedAt: refDate.toISOString()
      };
      await store.upsertNode(updatedTarget);
      if (input.sqlDb) {
        await breakQualitySealInDb(input.sqlDb, target.id, "Version Discovery Scanner", sealBreakReason);
      }
    }
  }

  const batchInput = {
    batchTitle: `Versionsskanning: ${target.name} (${refDate.toISOString().slice(0, 10)})`,
    agentSource: "Version Discovery Scanner",
    dryRun,
    items: proposalItems
  };

  const batchResult =
    proposalItems.length > 0
      ? input.sqlDb
        ? await submitStructuralProposalsBatchInDb(input.sqlDb, batchInput)
        : buildStructuralProposalsBatch(batchInput)
      : { createdCount: 0, batchId: null };

  return {
    dryRun,
    scannedAt: refDate.toISOString(),
    targetObjectId: target.id,
    targetObjectName: target.name,
    extractedCount: enriched.length,
    extracted: enriched,
    boundVersionsCount,
    sealBroken,
    sealBreakReason,
    proposalsCreatedCount: batchResult.createdCount,
    proposalsBatchId: batchResult.batchId
  };
}
