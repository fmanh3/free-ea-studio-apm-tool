export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

const LENS_ENUM = [
  "standard",
  "time",
  "lifecycle",
  "tempo",
  "seal",
  "dataclass",
  "deviation",
  "domain",
  "initiative"
];

/**
 * Kanoniska MCP-verktygsdefinitioner (Issue #129 — uppdelad ur mcpServer.ts med engelsk namnharmonisering).
 */
export const MCP_TOOLS: McpToolDefinition[] = [
  // ==================== 1. METAMODELL & EA STUDIO CANVAS ====================
  {
    name: "get_agent_guide",
    description: "Hämta instruktioner och riktlinjer för hur autonoma agenter modellerar arkitektur i EA-Studio.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "get_model_guide",
    description: "Hämta arkitekturmetamodell v2 och klassificeringsregler (Applikation, Service, Komponent, Förmåga, Information).",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "get_classification_guide",
    description: "Hämta organisations- och molnneutral klassningsguide (Treklövern, COMPOSED_OF vs DEPENDS_ON, COMMERCIALIZED_AS, technicalControl och Fynd-principen).",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "get_proposable_fields",
    description: "Hämta exakta proponerbara fält, svenska etiketter, stängda värdemängder (options), härledda fält samt spärrar från technicalControl för en EAObjectType eller specifikt objekt.",
    inputSchema: {
      type: "object",
      properties: {
        objectType: {
          type: "string",
          description: "Valfri EAObjectType (t.ex. Applikation, Service, Komponent, Information)"
        },
        objectId: {
          type: "string",
          description: "Valfritt målobjekts ID eller namn för kontextmedveten filtrering mot technicalControl"
        }
      }
    }
  },
  {
    name: "get_vocabulary",
    description: "Lista alla godkända objekttyper, relationstyper och tillåtna ändar enligt ArchiMate-metamodellen.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "list_boards",
    description: "Lista alla rittavlor (boards) och flikar (pages) i arbetsytan.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "get_page",
    description: "Hämta fullständig JSON-struktur för en specifik flik (noder, relationer, grupper, flikstatus).",
    inputSchema: {
      type: "object",
      properties: {
        boardId: { type: "string", description: "Tavlans ID eller namn" },
        pageId: { type: "string", description: "Flikens ID eller namn" },
        lensId: {
          type: "string",
          enum: LENS_ENUM,
          description: "Valfri datadriven lins att färglägga och inkludera teckenförklaring för i SVG-exporten"
        },
        parameterId: { type: "string", description: "Valfritt Initiativ-ID när lensId='initiative'" }
      },
      required: ["boardId"]
    }
  },
  {
    name: "describe_page",
    description: "Generera en läsbar textuell sammanfattning av en flik med alla dess element och kopplingar.",
    inputSchema: {
      type: "object",
      properties: {
        boardId: { type: "string", description: "Tavlans ID eller namn" },
        pageId: { type: "string", description: "Flikens ID eller namn" },
        lensId: {
          type: "string",
          enum: LENS_ENUM,
          description: "Valfri datadriven lins att färglägga och inkludera teckenförklaring för i SVG-exporten"
        },
        parameterId: { type: "string", description: "Valfritt Initiativ-ID när lensId='initiative'" }
      },
      required: ["boardId"]
    }
  },
  {
    name: "apply_spec",
    description: "Deklarativt rita eller uppdatera en hel flik med noder, simbanor, grupper och relationer i en enda atomär transaktion.",
    inputSchema: {
      type: "object",
      properties: {
        board: { type: "string", description: "Tavlans namn (skapas om den saknas)" },
        baseRevision: { type: "number", description: "Valfritt revisionslås för optimistisk samtidighetskontroll" },
        dryRun: { type: "boolean", description: "Validera och provkör utan att mutera tavlan" },
        page: {
          type: "object",
          properties: {
            name: { type: "string", description: "Flikens namn" },
            architectureState: { type: "string", enum: ["current", "transition", "target"] },
            reviewStatus: { type: "string", enum: ["draft", "review", "reviewed"] }
          },
          required: ["name"]
        },
        nodes: {
          type: "array",
          items: {
            type: "object",
            properties: {
              key: { type: "string", description: "Lokal referensnyckel för relationer" },
              kind: { type: "string", description: "Objekttyp (process, application, capability, etc.)" },
              name: { type: "string", description: "Objektets namn" },
              x: { type: "number" },
              y: { type: "number" },
              description: { type: "string" },
              apm: { type: "string", description: "Valfritt APM-register-ID (t.ex. app-0) för direkt knytning" },
              changeStatus: { type: "string", enum: ["Oförändrad", "Införs", "Förändras", "Avvecklas"] }
            },
            required: ["key", "kind", "name"]
          }
        },
        edges: {
          type: "array",
          items: {
            type: "object",
            properties: {
              from: { type: "string", description: "Källans nyckel (key)" },
              to: { type: "string", description: "Målets nyckel (key)" },
              kind: { type: "string", description: "Relationstyp (precedes, serves, realizes, dependsOn, etc.)" },
              label: { type: "string" },
              routing: { type: "string", enum: ["orthogonal", "smooth", "straight"] }
            },
            required: ["from", "to"]
          }
        },
        lanes: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              roleKind: { type: "string", enum: ["role", "actor"] },
              x: { type: "number" },
              y: { type: "number" },
              width: { type: "number" },
              height: { type: "number" }
            },
            required: ["name"]
          }
        },
        groups: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              x: { type: "number" },
              y: { type: "number" },
              width: { type: "number" },
              height: { type: "number" }
            },
            required: ["name"]
          }
        },
        notes: {
          type: "array",
          items: {
            type: "object",
            properties: {
              text: { type: "string" },
              x: { type: "number" },
              y: { type: "number" }
            },
            required: ["text"]
          }
        }
      },
      required: ["board", "page"]
    }
  },
  {
    name: "find_apm",
    description: "Sök i det officiella APM-systemregistret efter applikationer, servicar, komponenter och förmågor.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Sökterm eller nyckelord" },
        type: { type: "string", description: "Filtrera på typ (Applikation, Service, Komponent, Formaga)" }
      },
      required: ["query"]
    }
  },
  {
    name: "compare_apm",
    description: "Jämför flikens ritade relationer mot APM-registrets kanoniska beroenden och identifiera dolda beroenden.",
    inputSchema: {
      type: "object",
      properties: {
        boardId: { type: "string", description: "Tavlans ID eller namn" },
        pageId: { type: "string", description: "Flikens ID eller namn" },
        lensId: {
          type: "string",
          enum: LENS_ENUM,
          description: "Valfri datadriven lins att färglägga och inkludera teckenförklaring för i SVG-exporten"
        },
        parameterId: { type: "string", description: "Valfritt Initiativ-ID när lensId='initiative'" }
      },
      required: ["boardId"]
    }
  },
  {
    name: "undo",
    description: "Ångra en tidigare utförd apply_spec-ändring med hjälp av dess changeId.",
    inputSchema: {
      type: "object",
      properties: {
        changeId: { type: "string", description: "Ändrings-ID som returnerades från apply_spec" }
      },
      required: ["changeId"]
    }
  },
  {
    name: "propose_field_value",
    description: "Lägg ett granskningsbart berikningsförslag (Human-in-the-Loop, dryRun: true som standard) på ett objekt i APM Lens. Stoppar automatiskt härledda säkerhetsfält på tekniska objekt, avvecklade CMDB-fält och otillåtna fält vid technicalControl='None'.",
    inputSchema: {
      type: "object",
      properties: {
        objectId: { type: "string", description: "Målobjektets ID eller namn i APM-grafen (t.ex. app-0)" },
        fieldName: { type: "string", description: "Kanoniskt fältnamn från get_proposable_fields (t.ex. architectureState, portfolioAction, deliveryModel, deployModel, tempo)" },
        proposedValue: { type: "string", description: "Föreslaget nytt värde (måste matcha stängd värdemängd om options finns)" },
        source: { type: "string", description: "Källa eller referens (t.ex. repo, CMDB-export eller arkitekturanalys)" },
        evidenceLevel: { type: "string", enum: ["Observed", "Declared", "Inferred"], description: "Evidensnivå för observationen" },
        rationale: { type: "string", description: "Motivering till varför ändringen föreslås" },
        confidence: { type: "number", description: "Konfidensgrad 0–100 (standard 85)" },
        dryRun: { type: "boolean", description: "Standard true: validera och provkör utan att köa förslag i databasen" }
      },
      required: ["objectId", "fieldName", "proposedValue"]
    }
  },
  {
    name: "validate_canvas_layout",
    description: "Geometrisk layout-validator. Kontrollerar om noder krockar, om pilar skär genom noder, eller om etiketter överlappar text.",
    inputSchema: {
      type: "object",
      properties: {
        boardId: { type: "string", description: "Tavlans ID (eller namn)" },
        pageId: { type: "string", description: "Flikens ID (eller namn)" },
        spec: { type: "object", description: "Valfri CanvasSpec att validera direkt utan att spara" }
      }
    }
  },
  {
    name: "auto_layout_canvas",
    description: "Automatisk hierarkisk layout (Dagre) för en rittavla eller CanvasSpec. Beräknar optimala korsningsfria koordinater och ankarriktningar.",
    inputSchema: {
      type: "object",
      properties: {
        boardId: { type: "string", description: "Tavlans ID (eller namn)" },
        pageId: { type: "string", description: "Flikens ID (eller namn)" },
        direction: { type: "string", enum: ["TB", "LR", "BT", "RL"], description: "Layoutriktning (TB = Top to Bottom, LR = Left to Right)" },
        nodeSpacing: { type: "number", description: "Minsta avstånd mellan noder i samma lager (standard 80)" },
        layerSpacing: { type: "number", description: "Minsta avstånd mellan hierarkiska lager (standard 140)" }
      },
      required: ["boardId", "pageId"]
    }
  },
  {
    name: "get_canvas_preview",
    description: "Hämta en visuell vektorbild (SVG) av en specifik rittavla/flik så att multimodala AI-agenter kan granska den visuella layouten.",
    inputSchema: {
      type: "object",
      properties: {
        boardId: { type: "string", description: "Tavlans ID eller namn" },
        pageId: { type: "string", description: "Flikens ID eller namn" },
        lensId: {
          type: "string",
          enum: LENS_ENUM,
          description: "Valfri datadriven lins att färglägga och inkludera teckenförklaring för i SVG-exporten"
        },
        parameterId: { type: "string", description: "Valfritt Initiativ-ID när lensId='initiative'" }
      },
      required: ["boardId"]
    }
  },
  {
    name: "set_lens",
    description: "Aktivera och utvärdera en datadriven lins på en flik i EA Studio (t.ex. time, lifecycle, tempo, seal, dataclass, deviation, domain eller parametriserad initiative) och spara som flikens defaultLens.",
    inputSchema: {
      type: "object",
      properties: {
        boardId: { type: "string" },
        pageId: { type: "string" },
        lensId: {
          type: "string",
          enum: LENS_ENUM
        },
        parameterId: { type: "string", description: "Initiativ-ID när lensId='initiative'" },
        optionId: { type: "string", description: "Valfritt beslutsalternativ-ID när lensId='initiative'" }
      },
      required: ["boardId", "lensId"]
    }
  },
  {
    name: "compare_pages",
    description: "Jämför 2 till 10 flikar sida vid sida (t.ex. Nuläge, Omställning, Målbild eller Alternativ A/B) över objekt, förändringsstatus och relationer inkl. Ersätts av (replaces).",
    inputSchema: {
      type: "object",
      properties: {
        boardId: { type: "string" },
        pageIds: { type: "array", items: { type: "string" }, description: "2–10 flik-IDn eller fliknamn (utelämna för alla flikar på tavlan)" },
        onlyDifferences: { type: "boolean", description: "Visa enbart rader med skillnader eller aktiv förändringsstatus" }
      },
      required: ["boardId"]
    }
  },
  {
    name: "list_versions",
    description: "Lista sparade oföränderliga versionsögonblicksbilder (snapshots) för en flik.",
    inputSchema: {
      type: "object",
      properties: {
        boardId: { type: "string" },
        pageId: { type: "string" }
      },
      required: ["boardId"]
    }
  },
  {
    name: "save_version",
    description: "Spara en namngiven, oföränderlig versionsögonblicksbild av en flik i EA Studio.",
    inputSchema: {
      type: "object",
      properties: {
        boardId: { type: "string" },
        pageId: { type: "string" },
        label: { type: "string" },
        savedBy: { type: "string" }
      },
      required: ["boardId"]
    }
  },
  {
    name: "restore_version",
    description: "Återställ en flik i EA Studio till en tidigare sparad versionsögonblicksbild.",
    inputSchema: {
      type: "object",
      properties: {
        boardId: { type: "string" },
        pageId: { type: "string" },
        versionNumber: { type: "number" }
      },
      required: ["boardId", "versionNumber"]
    }
  },
  {
    name: "diff_page",
    description: "Beräkna strukturell diff (nya, borttagna och ändrade noder/relationer) för en flik mot en sparad version eller en annan flik.",
    inputSchema: {
      type: "object",
      properties: {
        boardId: { type: "string" },
        pageId: { type: "string" },
        againstVersion: { type: "number" },
        againstPageId: { type: "string" }
      },
      required: ["boardId"]
    }
  },
  {
    name: "delete_items",
    description: "Atomärt ta bort specifika noder (inklusive vidhängande pilar) och/eller relationer från en flik med revisionskontroll.",
    inputSchema: {
      type: "object",
      properties: {
        boardId: { type: "string" },
        pageId: { type: "string" },
        nodeIds: { type: "array", items: { type: "string" } },
        edgeIds: { type: "array", items: { type: "string" } },
        baseRevision: { type: "number" }
      },
      required: ["boardId"]
    }
  },
  {
    name: "save_page",
    description: "Spara eller skapa en enskild flik på en rittavla med sid-granulär revisionskontroll (expectedRevision) utan att påverka andra flikar.",
    inputSchema: {
      type: "object",
      properties: {
        boardId: { type: "string", description: "Tavlans ID eller namn" },
        pageId: { type: "string", description: "Flikens ID (valfritt vid nyskapande)" },
        name: { type: "string", description: "Flikens namn" },
        architectureState: { type: "string", enum: ["AsIs", "Transition", "Target"] },
        reviewStatus: { type: "string", enum: ["Draft", "InReview", "Approved"] },
        nodes: { type: "array", items: { type: "object" } },
        edges: { type: "array", items: { type: "object" } },
        expectedRevision: { type: "number", description: "Valfritt sid-revisionslås för optimistisk samtidighetskontroll" }
      },
      required: ["boardId", "name"]
    }
  },
  {
    name: "delete_page",
    description: "Ta bort en specifik flik från en rittavla (kaskadrensar bildelement, versioner och Yjs-historik).",
    inputSchema: {
      type: "object",
      properties: {
        boardId: { type: "string", description: "Tavlans ID eller namn" },
        pageId: { type: "string", description: "Flikens ID eller namn" }
      },
      required: ["boardId", "pageId"]
    }
  },
  {
    name: "get_diagram_occurrences",
    description: "Hämta Where-used-förekomster: alla arkitekturtavlor och flikar i EA Studio där ett givet APM-objekt (objectId) finns ritat.",
    inputSchema: {
      type: "object",
      properties: {
        objectId: { type: "string", description: "Kanoniskt APM-objekt-ID (t.ex. app-0)" }
      },
      required: ["objectId"]
    }
  },

  // ==================== 2. PORTFÖLJMATRISER, FÖRVALTNING, LIVSCYKEL & OMVÄRLDSRADAR ====================
  {
    name: "get_matrix",
    description: "Generera korsmatris över APM-grafen (Applikation×Förmåga inkl. uppåthärledning, Applikation×Information S/L/Ä med masterkonflikt-kontroll, Applikation×Komponent EOL, Team×Applikation, Applikation×Leverantör) med luckanalys överst.",
    inputSchema: {
      type: "object",
      properties: {
        preset: {
          type: "string",
          enum: [
            "app_x_capability",
            "app_x_information",
            "app_x_component",
            "team_x_app",
            "app_x_vendor",
            "process_x_capability",
            "process_x_information",
            "process_x_app",
            "custom"
          ],
          description: "Matrisförval"
        },
        rowType: { type: "string" },
        colType: { type: "string" },
        transpose: { type: "boolean", description: "Transponera rader och kolumner" },
        gapsFirst: { type: "boolean", description: "Sortera luckor (utan koppling) överst/vänster" },
        domainId: { type: "string", description: "Valfritt Produktområde-ID" }
      }
    }
  },
  {
    name: "get_data_quality",
    description: "Hämta samlad datakvalitets- och förvaltningsrapport (kvalitetssigill per team, ägarlösa objekt, okända komponentversioner, TIME-avvikelser mot EOL, S/L/Ä-masterkonflikter och externa personuppgiftsflöden).",
    inputSchema: {
      type: "object",
      properties: {
        teamId: { type: "string", description: "Valfritt Team-ID" }
      }
    }
  },
  {
    name: "get_capability_map",
    description: "Hämta förmågekarta (L1..LN) med perspektivfiltrering (Business/VF vs Platform/ITP), täckningsstatus, omappade workshopfynd och P1–P3 beräknad TIME-fördelning.",
    inputSchema: {
      type: "object",
      properties: {
        perspective: { type: "string", enum: ["Business", "Platform"], description: "Filtrera på VF (Business) eller ITP (Platform)" },
        domainId: { type: "string", description: "Valfritt Produktområde-ID" },
        level: { type: "number", description: "Valfri hierarkinivå (1..N)" },
        capabilityCategory: { type: "string", enum: ["Core", "Supporting", "Management"] },
        isDraft: { type: "boolean" },
        coverageStatus: { type: "string", enum: ["covered", "phase_out_risk", "uncovered"] },
        q: { type: "string" }
      }
    }
  },
  {
    name: "get_lifecycle_horizon",
    description: "Hämta 24-månaders teknisk livscykelhorisont över Applikation och Service med EOL-kvartal, LCM-varningar och Okänd-versionsluckor.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "sync_component_eol",
    description: "Synkronisera livscykeldatum för Komponentversioner mot endoflife.date (med offline-fallback).",
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", description: "Valfri produktslug (t.ex. postgresql, nodejs, apache-kafka)" }
      }
    }
  },
  {
    name: "scan_ecosystem_horizon_changes",
    description: "Kör proaktiv AI-omvärldsbevakning (Horizon Scanning) mot Leverantör, Produkt, Komponent (endoflife.date + CERT-SE/CISA KEV + M&A/licensskiften), beräkna SEK/h förmågeexponering, bryt kvalitetssigill vid hög risk och köa granskningsbara påverkansförslag.",
    inputSchema: {
      type: "object",
      properties: {
        minSeverity: { type: "string", enum: ["Critical", "High", "Medium", "Low"] },
        applyGovernanceEffects: { type: "boolean", description: "Standard true: bryt kvalitetssigill och köa strukturförslag för Critical/High" },
        customSignals: {
          type: "array",
          items: {
            type: "object",
            properties: {
              title: { type: "string" },
              category: { type: "string" },
              severity: { type: "string", enum: ["Critical", "High", "Medium", "Low"] },
              sourceName: { type: "string" },
              targetKeywords: { type: "array", items: { type: "string" } },
              summary: { type: "string" },
              recommendedAction: { type: "string", enum: ["Migrate", "Eliminate", "Tolerate", "ReviewContract", "PatchImmediately"] }
            },
            required: ["title", "category", "severity", "sourceName", "targetKeywords", "summary", "recommendedAction"]
          }
        }
      }
    }
  },

  // ==================== 3. INGEST (ENTRA ID & REPO/MOLNVERSIONSUPPTÄCKT) & PRODUKTOMRÅDEN ====================
  {
    name: "get_entra_sso_compliance",
    description: "Hämta Entra ID-kopplingar (entraAppIds), åtkomstägare (accessOwnerTeamId), utgående certifikat/hemligheter (<60 dgr) och maskinellt härledda oberoende belägg för kravet SAAS-IAM-001.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "ingest_entra_applications",
    description: "Matcha en dump av Microsoft Entra App Registrations / Enterprise Applications mot Applikation och Service, härled SSO-efterlevnad (SAAS-IAM-001) och skapa granskningsförslag för skugg-IT (dryRun=true som standard).",
    inputSchema: {
      type: "object",
      properties: {
        dryRun: { type: "boolean", description: "Standard true (torrkörning utan att spara)" },
        agentSource: { type: "string" },
        entries: {
          type: "array",
          items: {
            type: "object",
            properties: {
              appId: { type: "string" },
              displayName: { type: "string" },
              ssoMode: { type: "string" },
              publisherDomain: { type: "string" },
              assignedGroups: { type: "array", items: { type: "string" } },
              credentialExpiryDate: { type: "string" },
              isEnabled: { type: "boolean" }
            },
            required: ["appId", "displayName"]
          }
        }
      }
    }
  },
  {
    name: "scan_repo_versions",
    description: "Skanna byggmanifester (package.json, .csproj, pom.xml, pyproject.toml, Dockerfile) och/eller molnruntime-JSON för en Applikation/Service, matcha mot Komponentversion/endoflife.date och bryt kvalitetssigill vid EOL (dryRun=true som standard).",
    inputSchema: {
      type: "object",
      properties: {
        targetObjectId: { type: "string", description: "ID på Applikation eller Service (t.ex. app-0)" },
        dryRun: { type: "boolean", description: "Standard true (torrkörning utan att mutera)" },
        artifacts: {
          type: "array",
          items: {
            type: "object",
            properties: {
              fileName: { type: "string" },
              content: { type: "string" },
              sourceRef: { type: "string" }
            },
            required: ["fileName", "content"]
          }
        },
        cloudRuntime: { type: "object" }
      },
      required: ["targetObjectId"]
    }
  },
  {
    name: "get_product_domain_portfolio",
    description: "Hämta produktområdeshierarki (A8-02), ansvarstriangel (A8-03), områdesportfölj med Transition/Target (A8-01, A8-06), avvikelser (A8-07) samt hygienkö för områdeslösa vs gemensamma plattformsobjekt (A8-08).",
    inputSchema: {
      type: "object",
      properties: {
        domainId: { type: "string", description: "Valfritt Produktområde-ID (t.ex. dom-1)" },
        includeDescendants: { type: "boolean", description: "Inkludera underområden i upprullning (standard true)" }
      }
    }
  },
  {
    name: "get_cross_domain_seams",
    description: "Analysera tvärdomän-sömmar mellan produktområden med skjuvningskraft S = K·Δτ (A8-04) samt delade Förmågor och Informationsdomäner/dubbelmaster över områdesgräns (A8-05).",
    inputSchema: {
      type: "object",
      properties: {
        domainId: { type: "string", description: "Valfritt Produktområde-ID att filtrera på" }
      }
    }
  },

  // ==================== 4. ZON 4 FÖRÄNDRINGSSTYRNING, UPPHANDLING & EVIDENSPRÖVNING ====================
  {
    name: "list_initiatives",
    description: "Lista alla förändringsinitiativ (Kampanj › Slag), deras beslutsalternativ och villkorad/gällande påverkan.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "list_intersections",
    description: "Detektera skärningspunkter (hotspots: Konflikt, Samordning, Gemensamt beroende, Synergi, Okänd tid) mellan pågående initiativ.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "get_initiative_overlap",
    description: "Hämta överlappsvy (Förmåga × befintliga realiserare + pågående initiativ) inför Make-vs-Buy-utredning.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "get_derived_impact",
    description: "Traversera härledd påverkan i 1–3 led (BFS) för ett initiativ och specifikt beslutsalternativ, inklusive grafstyrka och kunskapsluckor.",
    inputSchema: {
      type: "object",
      properties: {
        initiativeId: { type: "string" },
        maxHops: { type: "number", description: "1–3 led (standard 2)" },
        optionId: { type: "string", description: "Valfritt beslutsalternativ-ID" }
      },
      required: ["initiativeId"]
    }
  },
  {
    name: "list_requirement_libraries",
    description: "Lista versioner av det företagsgemensamma kravbiblioteket samt antal egna krav.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "get_requirements",
    description: "Hämta krav ur en specifik kravbiblioteksversion filtrerat på område eller leveransform (SaaS, Egen drift, On-prem).",
    inputSchema: {
      type: "object",
      properties: {
        versionNumber: { type: "number" },
        area: { type: "string" },
        deliveryForm: { type: "string", enum: ["SaaS", "Egen drift", "On-prem"] },
        leveransform: { type: "string", enum: ["SaaS", "Egen drift", "On-prem"], description: "Bakåtkompatibelt alias för deliveryForm" },
        initiativeId: { type: "string" }
      }
    }
  },
  {
    name: "compare_requirement_versions",
    description: "Jämför två versioner av kravbiblioteket (nya, ändrade och borttagna krav).",
    inputSchema: {
      type: "object",
      properties: {
        fromVersion: { type: "number" },
        toVersion: { type: "number" }
      },
      required: ["fromVersion", "toVersion"]
    }
  },
  {
    name: "list_proposals",
    description: "Lista granskningsköns strukturförslag och den aktiva avslags-ignoreringslistan.",
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["ALL", "pending", "accepted", "rejected"] },
        batchId: { type: "string" }
      }
    }
  },
  {
    name: "propose_relation",
    description: "Föreslå en ny eller borttagen relation i grafen som del av en granskningsbar omgång (respekterar avslags-ignoreringslistan).",
    inputSchema: {
      type: "object",
      properties: {
        batchId: { type: "string" },
        batchTitle: { type: "string" },
        action: { type: "string", enum: ["NyRelation", "TaBortRelation"] },
        sourceId: { type: "string" },
        targetId: { type: "string" },
        edgeType: { type: "string" },
        targetEdgeId: { type: "string" },
        coupling: { type: "number" },
        contract: { type: "string", description: "Kontraktsreferens (t.ex. openapi://...)" },
        kontrakt: { type: "string", description: "Bakåtkompatibelt alias för contract" },
        rationale: { type: "string" },
        confidence: { type: "number" },
        dryRun: { type: "boolean" }
      },
      required: ["rationale"]
    }
  },
  {
    name: "propose_object",
    description: "Föreslå ett nytt arkitekturobjekt i en av de 13 kanoniska korgarna (inkl. Process & Avvikelse; respekterar avslags-ignoreringslistan).",
    inputSchema: {
      type: "object",
      properties: {
        batchId: { type: "string" },
        batchTitle: { type: "string" },
        type: { type: "string" },
        name: { type: "string" },
        description: { type: "string" },
        rationale: { type: "string" },
        confidence: { type: "number" },
        dryRun: { type: "boolean" }
      },
      required: ["type", "name", "rationale"]
    }
  },
  {
    name: "propose_impacts",
    description: "Föreslå påverkansrader (Införs/Förändras/Avvecklas/Tar över/Ej påverkad) på ett initiativ i en samlad omgång, med krockkontroll ('Även i') och dryRun-stöd.",
    inputSchema: {
      type: "object",
      properties: {
        initiativeId: { type: "string" },
        batchId: { type: "string" },
        batchTitle: { type: "string" },
        dryRun: { type: "boolean" },
        impacts: {
          type: "array",
          items: {
            type: "object",
            properties: {
              objectId: { type: "string" },
              objectName: { type: "string" },
              objectType: { type: "string" },
              changeType: { type: "string", enum: ["Införs", "Förändras", "Avvecklas", "Tar över", "Ej påverkad"] },
              changeCategories: { type: "array", items: { type: "string" } },
              stepId: { type: "string" },
              optionIds: { type: "array", items: { type: "string" } },
              replacesObjectId: { type: "string" },
              hasMastershipChange: { type: "boolean" },
              informationId: { type: "string" },
              rationale: { type: "string" }
            },
            required: ["objectId", "objectName", "changeType"]
          }
        }
      },
      required: ["initiativeId", "impacts"]
    }
  },
  {
    name: "propose_initiative_impact",
    description: "Föreslå en enskild påverkansrad (inkl. stepId, hasMastershipChange & informationId för masterskapsbyte) till granskningskön (dryRun=true som standard).",
    inputSchema: {
      type: "object",
      properties: {
        initiativeId: { type: "string" },
        objectId: { type: "string" },
        objectName: { type: "string" },
        objectType: { type: "string" },
        changeType: { type: "string", enum: ["Införs", "Förändras", "Avvecklas", "Tar över", "Ej påverkad"] },
        changeCategories: { type: "array", items: { type: "string" } },
        stepId: { type: "string" },
        optionIds: { type: "array", items: { type: "string" } },
        replacesObjectId: { type: "string" },
        hasMastershipChange: { type: "boolean" },
        informationId: { type: "string" },
        rationale: { type: "string" },
        batchTitle: { type: "string" },
        dryRun: { type: "boolean", description: "Standard true" }
      },
      required: ["initiativeId", "objectId", "changeType"]
    }
  },
  {
    name: "list_decisions",
    description: "Lista enhetliga beslut (Architecture, Scenario, Initiative, ProcurementGoNoGo, ProcurementSelection) med alternativ, polymorfa objectLinks, dokumentlänkar och koncentrationsvarningar.",
    inputSchema: {
      type: "object",
      properties: {
        scope: {
          type: "string",
          enum: ["Architecture", "Scenario", "Initiative", "ProcurementGoNoGo", "ProcurementSelection"]
        },
        initiativeId: { type: "string" }
      }
    }
  },
  {
    name: "get_decision",
    description: "Hämta ett enhetligt beslut med fullständig alternativlista, objektlänkar, dokumentlänkar och länkade initiativ.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" }
      },
      required: ["id"]
    }
  },
  {
    name: "list_initiative_steps",
    description: "Lista övergångssteg (InitiativeStepRecord) för ett initiativ i kronologisk sortOrder inkl. ev. EA Studio-sidlänk.",
    inputSchema: {
      type: "object",
      properties: {
        initiativeId: { type: "string" }
      },
      required: ["initiativeId"]
    }
  },
  {
    name: "list_document_links",
    description: "Lista externa http(s)-dokumentlänkar (Behovsanalys, RFI, Svar, Rapport, Ovrigt) filtrerat per initiativ eller beslut.",
    inputSchema: {
      type: "object",
      properties: {
        initiativeId: { type: "string" },
        decisionId: { type: "string" }
      }
    }
  },
  {
    name: "get_procurement",
    description: "Hämta en eller flera upphandlingar/prövningar (Upphandling) under ett initiativ med kravurval, versionsnotis, P23-jävsstatus, prövade interna objekt (P24), Go/No-Go + Val-grindar och koncern-/infrakoncentrationsvarningar.",
    inputSchema: {
      type: "object",
      properties: {
        procurementId: { type: "string", description: "Specifikt Upphandlings-ID (t.ex. proc-billing-1)" },
        initiativeId: { type: "string", description: "Filtrera på Initiativ-ID om procurementId utelämnas" }
      }
    }
  },
  {
    name: "propose_requirements",
    description: "Lämna granskningsbara kravförslag (TypKrav) till en upphandling/initiativ med automatisk dubblettkontroll, versionsråd och P23-jävsnotis (dryRun=true som standard).",
    inputSchema: {
      type: "object",
      properties: {
        initiativeId: { type: "string" },
        procurementId: { type: "string" },
        dryRun: { type: "boolean", description: "Standard true" },
        items: {
          type: "array",
          items: {
            type: "object",
            properties: {
              reqKey: { type: "string" },
              title: { type: "string" },
              area: { type: "string" },
              sheet: { type: "string", enum: ["1 Baskrav", "2 Funktionella krav", "3 Leverans- & SaaS-krav"] },
              requirementText: { type: "string" },
              requirementType: { type: "string", enum: ["Skall", "Bör", "Redogör"] },
              typeOverrideRationale: { type: "string" },
              typ: { type: "string", enum: ["Skall", "Bör", "Redogör"], description: "Bakåtkompatibelt alias för requirementType" },
              typMotivering: { type: "string", description: "Bakåtkompatibelt alias för typeOverrideRationale" },
              weight: { type: "number", description: "Kravvikt 1–5" },
              planDependency: { type: "string", enum: ["Included", "AddOn", "Unknown"] },
              isDriver: { type: "boolean" },
              acceptanceCriterion: { type: "string" },
              rationale: { type: "string" }
            },
            required: ["title", "requirementText"]
          }
        }
      },
      required: ["initiativeId", "items"]
    }
  },
  {
    name: "propose_procurement_reviews",
    description: "Skapa granskningsförslag (TypProvning, P24) för befintliga applikationer/servicar/komponenter som får rollbyte (Införs, Tar över, Förändras: Masterskap) i ett initiativ (dryRun=true som standard).",
    inputSchema: {
      type: "object",
      properties: {
        initiativeId: { type: "string" },
        procurementId: { type: "string" },
        dryRun: { type: "boolean" }
      },
      required: ["initiativeId"]
    }
  },
  {
    name: "propose_candidate",
    description: "Föreslå en isolerad marknadskandidat (Produkt + Leverantör med isCandidate=true, legalName, vendorDomain, parentVendorId, infraOwnerId) för utredning i en upphandling (dryRun=true som standard).",
    inputSchema: {
      type: "object",
      properties: {
        procurementId: { type: "string" },
        optionName: { type: "string" },
        vendorName: { type: "string" },
        legalName: { type: "string" },
        vendorDomain: { type: "string", description: "Normaliserad webbdomän, t.ex. 'brevo.com'" },
        domain: { type: "string", description: "Bakåtkompatibelt alias för vendorDomain" },
        parentVendorId: { type: "string" },
        infraOwnerId: { type: "string" },
        productName: { type: "string" },
        dryRun: { type: "boolean" }
      },
      required: ["procurementId", "optionName", "vendorName"]
    }
  },
  {
    name: "propose_market_sounding",
    description: "Lämna in ett sammansatt marknadssonderingsförslag (kandidatleverantör med webbdomän + initiala kravbedömningar med belägg och källklass) till granskningskön (dryRun=true som standard; bakåtkompatibelt alias 'propose_sondering' stöds).",
    inputSchema: {
      type: "object",
      properties: {
        procurementId: { type: "string" },
        optionName: { type: "string" },
        vendorName: { type: "string" },
        legalName: { type: "string" },
        vendorDomain: { type: "string", description: "Normaliserad webbdomän, t.ex. 'stripe.com'" },
        domain: { type: "string", description: "Bakåtkompatibelt alias för vendorDomain" },
        parentVendorId: { type: "string" },
        infraOwnerId: { type: "string" },
        dryRun: { type: "boolean" },
        assessments: {
          type: "array",
          items: {
            type: "object",
            properties: {
              reqKey: { type: "string" },
              value: { type: "string", enum: ["Uppfyllt", "Delvis", "Ej uppfyllt", "Okänt"] },
              source: { type: "string" },
              quote: { type: "string" },
              url: { type: "string" },
              confidence: { type: "string", enum: ["Hög", "Medel", "Låg"] },
              sourceClass: { type: "string", enum: ["Oberoende", "Leverantörens", "Egen"] },
              varde: { type: "string", enum: ["Uppfyllt", "Delvis", "Ej uppfyllt", "Okänt"], description: "Bakåtkompatibelt alias för value" },
              kalla: { type: "string", description: "Bakåtkompatibelt alias för source" },
              citat: { type: "string", description: "Bakåtkompatibelt alias för quote" },
              konfidens: { type: "string", enum: ["Hög", "Medel", "Låg"], description: "Bakåtkompatibelt alias för confidence" },
              kallklass: { type: "string", enum: ["Oberoende", "Leverantörens", "Egen"], description: "Bakåtkompatibelt alias för sourceClass" }
            },
            required: ["reqKey"]
          }
        }
      },
      required: ["procurementId", "optionName", "vendorName", "assessments"]
    }
  },
  {
    name: "get_decision_assessment",
    description: "Hämta fullständig jämförelsematris (Kravurval × Alternativ) för ett beslut eller en upphandling, med nuläge som referenslinje (↑/↓/=), drivkrafter (🎯), belägg per cell, källklassfördelning, konfliktflaggor (⚠) och automatiska metodiska iakttagelser (evidensasymmetri).",
    inputSchema: {
      type: "object",
      properties: {
        decisionOrProcId: { type: "string", description: "Besluts-ID (t.ex. dec-val-1) eller Upphandlings-ID (t.ex. proc-billing-1)" },
        procurementId: { type: "string" }
      },
      required: ["decisionOrProcId"]
    }
  },
  {
    name: "submit_decision_assessment",
    description: "Registrera eller föreslå kravbedömningar med strukturerade belägg och källklass för ett alternativ (optionId) eller ett fristående internt prövningsobjekt (reviewedObjectId). Respekterar bekräftelseskydd och P23-jävsspärr (dryRun=true som standard).",
    inputSchema: {
      type: "object",
      properties: {
        decisionOrProcId: { type: "string" },
        optionId: { type: "string" },
        reviewedObjectId: { type: "string", description: "Fristående internt prövningsobjekt (XOR med optionId)" },
        actor: { type: "string" },
        dryRun: { type: "boolean", description: "Standard true" },
        rows: {
          type: "array",
          items: {
            type: "object",
            properties: {
              requirementId: { type: "string" },
              key: { type: "string" },
              varde: { type: "string", enum: ["Uppfyllt", "Delvis", "Ej uppfyllt", "Okänt", "Ej bedömt"] },
              value: { type: "string", enum: ["Uppfyllt", "Delvis", "Ej uppfyllt", "Okänt", "Ej bedömt"] },
              motivering: { type: "string" },
              rationale: { type: "string" },
              atgard: { type: "string", enum: ["RFI-fråga", "Uteslutning", "ingen"] },
              action: { type: "string", enum: ["RFI-fråga", "Uteslutning", "ingen"] },
              bekrafta: { type: "boolean" },
              confirm: { type: "boolean" },
              belagg: { type: "array", items: { type: "object" } },
              evidence: { type: "array", items: { type: "object" } }
            }
          }
        }
      },
      required: ["decisionOrProcId", "rows"]
    }
  },

  // ==================== 5. FRÅGEREGISTER, DATAKVALITETSHÄVSTÅNG & OBJEKTSMALLAR ====================
  {
    name: "list_questions",
    description: "Hämta det beräknade frågeregistret (T1–T8, A1–A8) där status (Besvaras / Delvis / Blockerad / Inte byggd / Utanför modellen) härleds dynamiskt ur >=50 % fälttäckning i grafen.",
    inputSchema: {
      type: "object",
      properties: {
        persona: { type: "string", description: "Valfri persona-kod (A1..A8)" },
        themeId: { type: "string", description: "Valfri temakod (T1..T8)" }
      }
    }
  },
  {
    name: "get_question_readiness",
    description: "Slå upp EN fråga i frågeregistret (t.ex. A1-15, A2-11, A8-04) inklusive exakt fälttäckning och listan av syskonfrågor som låses upp av samma fältinsats.",
    inputSchema: {
      type: "object",
      properties: {
        questionId: { type: "string" }
      },
      required: ["questionId"]
    }
  },
  {
    name: "get_data_quality_leverage",
    description: "Hämta MUST/SHOULD-kontraktsbrott, kända kvalitetsundantag, detekterade platshållarägare, tillitsprofil samt åtgärdslistan rangordnad efter Frågehävstång (vilket fält som låser upp flest blockerade arkitekturfrågor).",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "list_quality_exceptions",
    description: "Lista dokumenterade kvalitetsundantag (quality_exceptions) per objekt och scope (MissingInformationLink, MissingComponentLink, MissingCapabilityLink, MissingDomainLink). Skrivning sker enbart av människa via UI/REST (ADR 0009).",
    inputSchema: {
      type: "object",
      properties: {
        objectId: { type: "string" },
        objectType: { type: "string" },
        exceptionScope: {
          type: "string",
          enum: [
            "MissingInformationLink",
            "MissingComponentLink",
            "MissingCapabilityLink",
            "MissingDomainLink"
          ]
        }
      }
    }
  },
  {
    name: "get_contract_template",
    description: "Hämta MUST/SHOULD-fältkontrakt, kardinalitetsregler och kopierbar JSON-exempelpayload (A7-02) för en eller samtliga EAObjectType.",
    inputSchema: {
      type: "object",
      properties: {
        objectType: { type: "string", description: "Valfri EAObjectType, t.ex. Applikation, Service, Komponent, Process, Avvikelse, Produktomrade" }
      }
    }
  }
];
