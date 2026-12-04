import puppeteer from "puppeteer-core";

const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  console.log("=== COMPREHENSIVE AUTOMATED VERIFICATION SEQUENCE ===");
  
  const browser = await puppeteer.launch({
    executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox"]
  });

  const page = await browser.newPage();
  
  // Track browser logs and exceptions
  const consoleErrors = [];
  page.on("console", msg => {
    if (msg.type() === "error") {
      consoleErrors.push(msg.text());
      console.log("[BROWSER ERROR]:", msg.text());
    } else if (msg.text().includes("YJS") || msg.text().includes("SYNC") || msg.text().includes("Blast") || msg.text().includes("Scenario") || msg.text().includes("failover")) {
      console.log("[BROWSER LOG]:", msg.text());
    }
  });

  page.on("pageerror", err => {
    consoleErrors.push(err.toString());
    console.error("[BROWSER EXCEPTION]:", err.toString());
  });

  try {
    console.log("Connecting to LOCAL production server on http://localhost:8080...");
    await page.goto("http://localhost:8080", { waitUntil: "networkidle2" });

    // Step 1: Login
    console.log("Step 1: Unlocking app with password 'labb-ea-2026'...");
    await page.waitForSelector('input[type="password"]', { timeout: 5000 });
    await page.type('input[type="password"]', "labb-ea-2026");
    await page.click('button[type="submit"]');
    
    // CRITICAL: Wait 8 seconds to allow local GCP Firestore authentication timeouts/failovers to cleanly complete!
    console.log("Waiting 8 seconds for database failovers and rendering...");
    await delay(8000);

    // Step 2: APM Lens - Catalog & Blast Radius Analysis
    console.log("Step 2: Testing APM Lens - Asset Catalog & Blast Radius...");
    // Click "EA Asset Catalog" tab button
    await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll("button"));
      const catButton = buttons.find(b => b.textContent.includes("EA Asset Catalog"));
      if (catButton) {
        catButton.click();
        console.log("Clicked 'EA Asset Catalog' tab button successfully!");
      } else {
        console.log("EA Asset Catalog tab button NOT found!");
      }
    });
    await delay(2000);

    // Ensure the Catalog Type is set to "Applikation" so that "Mainframe Billing Engine" is visible!
    console.log("Setting catalog type filter to 'Applikation'...");
    await page.evaluate(() => {
      const selects = Array.from(document.querySelectorAll("select"));
      // The object type selector select is the first select in the main area
      const select = selects[0];
      if (select) {
        select.value = "Applikation";
        select.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });
    await delay(3000); // Wait for table update

    // Click "Analysera" on Mainframe Billing Engine row
    console.log("Triggering Blast Radius Analysis for 'Mainframe Billing Engine'...");
    const clickedBlastRadius = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll("tr"));
      const billingRow = rows.find(r => r.textContent.includes("Mainframe Billing Engine"));
      if (!billingRow) return { success: false, reason: "Mainframe Billing Engine row not found" };
      
      const analyzeBtn = billingRow.querySelector("button");
      if (!analyzeBtn) return { success: false, reason: "Analyze button not found in row" };
      
      analyzeBtn.click();
      return { success: true };
    });
    console.log("Click Analysera button result:", clickedBlastRadius);
    
    // CRITICAL: Wait 10 seconds to allow the backend's Neo4j connection failovers (5s timeout) to fully complete and return the JSON payload!
    console.log("Waiting 10 seconds for Blast Radius analysis to fetch and render...");
    await delay(10000);

    // Take Blast Radius screenshot
    await page.screenshot({ path: "screenshot_blast_radius.png" });
    console.log("Saved screenshot: screenshot_blast_radius.png");

    // Verify Blast Radius report content
    const blastReportText = await page.evaluate(() => {
      const bodyText = document.body.textContent;
      const hasBlastHeader = bodyText.includes("Blast Radius Analys");
      const hasBlastIndex = bodyText.includes("Blast Index");
      const hasKedjeeffekter = bodyText.includes("Kedjeeffekter i landskapet");
      
      return {
        hasBlastHeader,
        hasBlastIndex,
        hasKedjeeffekter,
        bodyLength: bodyText.length,
        textSample: bodyText.includes("Blast Index") ? bodyText.substring(bodyText.indexOf("Blast Index") - 50, bodyText.indexOf("Blast Index") + 250) : "N/A"
      };
    });
    console.log("Blast Radius Report check:", blastReportText);


    // Step 3: APM Lens - Scenarios Dropdown & Commit Decision
    console.log("Step 3: Testing APM Lens - Scenario Comparison Matrix...");
    // Click "Transitioner & Scenarier" tab button
    await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll("button"));
      const transButton = buttons.find(b => b.textContent.includes("Transitioner") || b.textContent.includes("Scenarier"));
      if (transButton) transButton.click();
    });
    await delay(2000);

    // Verify scenario dropdown select exists and select Scenario 2
    const scenarioDropdownResult = await page.evaluate(() => {
      const select = document.querySelector("select");
      if (!select) return { success: false, reason: "Scenario select dropdown not found" };
      
      const options = Array.from(select.querySelectorAll("option")).map(o => ({ value: o.value, text: o.textContent }));
      
      select.value = "sc-2";
      select.dispatchEvent(new Event("change", { bubbles: true }));
      
      return { success: true, options };
    });
    console.log("Scenario Dropdown list & select sc-2 result:", scenarioDropdownResult);
    await delay(2000);

    // Take Scenarios screenshot
    await page.screenshot({ path: "screenshot_scenarios_dropdown.png" });
    console.log("Saved screenshot: screenshot_scenarios_dropdown.png");

    // Commit decision on Alternative A
    console.log("Committing decision for Alternative A on Scenario 2...");
    const decisionResult = await page.evaluate(() => {
      const decideButtons = Array.from(document.querySelectorAll("button")).filter(b => b.textContent.includes("Besluta denna väg"));
      if (decideButtons.length === 0) return { success: false, reason: "No 'Besluta denna väg' buttons found" };
      
      decideButtons[0].click(); // Click Alt A
      return { success: true };
    });
    console.log("Commit decision click result:", decisionResult);
    await delay(2500);


    // Step 4: EA Studio - No-Wipe Multiplayer Spawning
    console.log("Step 4: Testing EA Studio - Multi-Page Isolation & No-Wipe Spawning...");
    // Switch to EA Studio app
    await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll("button"));
      const eaButton = buttons.find(b => b.textContent.includes("EA Studio"));
      if (eaButton) eaButton.click();
    });
    await delay(2000);

    // Click "+ Tavla" to create a board
    page.on("dialog", async dialog => {
      console.log("Dialog popped up:", dialog.message());
      await dialog.accept("test-automation-5");
    });
    await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll("button"));
      const addBoardBtn = buttons.find(b => b.textContent.includes("+ Tavla") || b.textContent.includes("+ Board"));
      if (addBoardBtn) addBoardBtn.click();
    });
    await delay(2000);

    // Select the 'test-automation-5' board
    await page.evaluate(() => {
      const divs = Array.from(document.querySelectorAll("div"));
      const testBtn = divs.find(d => d.textContent.includes("test-automation-5"));
      if (testBtn) testBtn.click();
    });
    await delay(2000);

    let initialNodes = await page.evaluate(() => document.querySelectorAll(".react-flow__node").length);
    console.log(`Initial node count on board 'test-automation-5': ${initialNodes}`);

    // Switch to 'SKISS' group in palette to find Group Element
    console.log("Switching palette to 'SKISS' tab...");
    await page.evaluate(() => {
      const b = Array.from(document.querySelectorAll('button')).find(x => x.textContent && x.textContent.includes('SKISS'));
      if (b) b.click();
    });
    await delay(400);

    // Click 'Skapa Group Element' to spawn the first node
    console.log("Spawning first group element...");
    const groupButton = await page.$('button[title="Skapa Group Element"]');
    if (!groupButton) throw new Error("Could not find spawn button in EA Studio toolbar");
    await groupButton.click();
    await delay(2000);

    let nodesCount1 = await page.evaluate(() => document.querySelectorAll(".react-flow__node").length);
    console.log(`Node count after first spawn: ${nodesCount1}`);

    // Click again to spawn the second node
    console.log("Spawning second group element...");
    await groupButton.click();
    await delay(2000);

    let nodesCount2 = await page.evaluate(() => document.querySelectorAll(".react-flow__node").length);
    console.log(`Node count after second spawn: ${nodesCount2}`);

    // Take EA Studio screenshot
    await page.screenshot({ path: "screenshot_ea_studio_no_wipe.png" });
    console.log("Saved screenshot: screenshot_ea_studio_no_wipe.png");

    if (nodesCount2 === initialNodes + 2) {
      console.log("SUCCESS: EA Studio spawned elements correctly without wiping the board!");
    } else {
      console.log(`FAIL: Expected ${initialNodes + 2} nodes on canvas, but found: ${nodesCount2}`);
    }

    // Step 4: Testing Collapsible Panels (Issue #7 & #8)
    console.log("Step 4: Testing Collapsible Panels (Issue #7 & #8)...");
    
    // Check initial panel dimensions
    const dimensionsInitial = await page.evaluate(() => {
      const asides = Array.from(document.querySelectorAll("aside"));
      const main = document.querySelector("main");
      return {
        leftWidth: asides[0] ? asides[0].getBoundingClientRect().width : 0,
        rightWidth: asides[1] ? asides[1].getBoundingClientRect().width : 0,
        mainWidth: main ? main.getBoundingClientRect().width : 0
      };
    });
    console.log("Initial dimensions:", dimensionsInitial);

    // Collapse left sidebar
    console.log("Collapsing left sidebar...");
    await page.evaluate(() => {
      const btn = document.querySelector('button[title*="katalogpanel"]');
      if (btn) btn.click();
    });
    await delay(600);

    // Collapse right inspector
    console.log("Collapsing right inspector...");
    await page.evaluate(() => {
      const btn = document.querySelector('button[title*="inspektör"]');
      if (btn) btn.click();
    });
    await delay(600);

    const dimensionsCollapsed = await page.evaluate(() => {
      const asides = Array.from(document.querySelectorAll("aside"));
      const main = document.querySelector("main");
      return {
        leftWidth: asides[0] ? asides[0].getBoundingClientRect().width : 0,
        rightWidth: asides[1] ? asides[1].getBoundingClientRect().width : 0,
        mainWidth: main ? main.getBoundingClientRect().width : 0
      };
    });
    console.log("Dimensions in Zen Mode (collapsed):", dimensionsCollapsed);

    if (dimensionsCollapsed.leftWidth === 0 && dimensionsCollapsed.rightWidth === 0 && dimensionsCollapsed.mainWidth > dimensionsInitial.mainWidth) {
      console.log("SUCCESS: Both sidebars collapsed to 0px and canvas expanded to full width!");
    } else {
      console.error("FAIL: Sidebars did not collapse as expected:", dimensionsCollapsed);
    }

    // Capture screenshot of Zen Mode
    await page.screenshot({ path: "screenshot_zen_mode.png" });
    console.log("Saved screenshot: screenshot_zen_mode.png");

    // Test Keyboard shortcuts ('b' and 'i')
    console.log("Testing keyboard shortcuts 'b' and 'i' to reopen sidebars...");
    await page.keyboard.press("b");
    await delay(600);
    await page.keyboard.press("i");
    await delay(600);

    const dimensionsRestored = await page.evaluate(() => {
      const asides = Array.from(document.querySelectorAll("aside"));
      return {
        leftWidth: asides[0] ? asides[0].getBoundingClientRect().width : 0,
        rightWidth: asides[1] ? asides[1].getBoundingClientRect().width : 0
      };
    });
    console.log("Dimensions after keyboard toggle ('b' & 'i'):", dimensionsRestored);

    if (dimensionsRestored.leftWidth > 200 && dimensionsRestored.rightWidth > 200) {
      console.log("SUCCESS: Keyboard shortcuts 'b' and 'i' successfully toggled panels!");
    } else {
      console.error("FAIL: Keyboard toggle failed:", dimensionsRestored);
    }

    // Step 5: Testing Node Resizer (Issue #1) and Smart Alignment Guides (Issue #2)
    console.log("Step 5: Testing Node Resizer (Issue #1) and Smart Alignment Guides (Issue #2)...");
    
    // Spawn an Applikation node
    console.log("Switching palette to 'STÖD' tab and spawning an Applikation node...");
    await page.evaluate(() => {
      const b = Array.from(document.querySelectorAll('button')).find(x => x.textContent && x.textContent.includes('STÖD'));
      if (b) b.click();
    });
    await delay(400);

    const appButton = await page.$('button[title="Skapa Applikation"]');
    if (appButton) {
      await appButton.click();
      await delay(1000);
    }

    // Click on the newly spawned node using native page.click to trigger React Flow selection
    console.log("Clicking node on canvas using Puppeteer native click...");
    const nodeEl = await page.$(".react-flow__node-appNode") || await page.$(".react-flow__node");
    if (nodeEl) {
      await nodeEl.click();
      await delay(600);
    }

    const resizerControls = await page.evaluate(() => {
      const handles = document.querySelectorAll(".react-flow__resize-control");
      return {
        count: handles.length,
        hasTopLeft: !!document.querySelector(".react-flow__resize-control.top.left"),
        hasBottomRight: !!document.querySelector(".react-flow__resize-control.bottom.right")
      };
    });
    console.log("NodeResizer handles check:", resizerControls);

    if (resizerControls.count >= 4) {
      console.log(`SUCCESS: NodeResizer rendered ${resizerControls.count} active drag handles on selected node!`);
    } else {
      console.error("FAIL: Expected NodeResizer handles on selected node, but found:", resizerControls.count);
    }

    await page.screenshot({ path: "screenshot_node_resizer.png" });
    console.log("Saved screenshot: screenshot_node_resizer.png");

    // Step 6: Testing ArchiMate Palette (Issue #6) and Swimlane (Issue #22)
    console.log("Step 6: Testing ArchiMate Palette (Issue #6) and Swimlane (Issue #22)...");

    // Click on palette chip 'SYFTE'
    console.log("Clicking palette chip 'SYFTE'...");
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("button")).find(b => b.textContent && b.textContent.includes("SYFTE"));
      if (btn) btn.click();
    });
    await delay(400);

    // Spawn an Intressent node
    console.log("Spawning an Intressent node from SYFTE...");
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("button")).find(b => b.textContent && b.textContent.includes("Intressent"));
      if (btn) btn.click();
    });
    await delay(600);

    // Click on palette chip 'STÖD'
    console.log("Clicking palette chip 'STÖD'...");
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("button")).find(b => b.textContent && b.textContent.includes("STÖD"));
      if (btn) btn.click();
    });
    await delay(400);

    // Spawn a Komponent node
    console.log("Spawning a Komponent node from STÖD...");
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("button")).find(b => b.textContent && b.textContent.includes("Komponent"));
      if (btn) btn.click();
    });
    await delay(600);

    // Click on palette chip 'SKISS'
    console.log("Clicking palette chip 'SKISS'...");
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("button")).find(b => b.textContent && b.textContent.includes("SKISS"));
      if (btn) btn.click();
    });
    await delay(400);

    // Spawn a Swimlane
    console.log("Spawning a Simbana (Swimlane) container...");
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("button")).find(b => b.textContent && b.textContent.includes("Simbana"));
      if (btn) btn.click();
    });
    await delay(600);

    const paletteVerification = await page.evaluate(() => {
      const nodes = Array.from(document.querySelectorAll(".react-flow__node"));
      const hasIntressent = nodes.some(n => n.textContent && n.textContent.includes("Intressent"));
      const hasKomponent = nodes.some(n => n.textContent && n.textContent.includes("Komponent"));
      const hasSwimlane = nodes.some(n => n.textContent && n.textContent.includes("Simbana"));
      return {
        totalNodes: nodes.length,
        hasIntressent,
        hasKomponent,
        hasSwimlane
      };
    });
    console.log("Palette and Swimlane verification result:", paletteVerification);

    if (paletteVerification.hasIntressent && paletteVerification.hasKomponent && paletteVerification.hasSwimlane) {
      console.log("SUCCESS: ArchiMate palette and Swimlane rendered nodes correctly!");
    } else {
      console.error("FAIL: Expected Intressent, Komponent, and Swimlane on board, but got:", paletteVerification);
    }

    await page.screenshot({ path: "screenshot_archimate_palette.png" });
    console.log("Saved screenshot: screenshot_archimate_palette.png");

    // Step 7: Testing RelationshipEdge (Issue #3, #4, #5)
    console.log("Step 7: Testing RelationshipEdge (Issue #3, #4, #5)...");

    // Connect two nodes on canvas to create a RelationshipEdge
    console.log("Creating RelationshipEdge between two nodes with handles on canvas...");
    const createRes = await page.evaluate(() => {
      const sourceHandle = document.querySelector(".react-flow__handle-bottom");
      const targetHandles = Array.from(document.querySelectorAll(".react-flow__handle-top"));
      let created = false;
      let id1 = "", id2 = "";
      if (sourceHandle) {
        const node1 = sourceHandle.closest(".react-flow__node");
        id1 = node1 ? node1.getAttribute("data-id") || "" : "";
        
        // Find a different target node that has a top handle
        const targetNode = targetHandles
          .map(h => h.closest(".react-flow__node"))
          .find(n => n && n.getAttribute("data-id") !== id1);
        
        id2 = targetNode ? targetNode.getAttribute("data-id") || "" : "";

        if (id1 && id2 && typeof window.__ea_createEdge === "function") {
          window.__ea_createEdge(id1, id2);
          created = true;
        }
      }
      return { fnExists: typeof window.__ea_createEdge === "function", id1, id2, created };
    });
    console.log("CreateEdge result:", createRes);
    await delay(1200);

    // Verify RelationshipEdge renders on canvas
    const edgeVerification = await page.evaluate(() => {
      const edges = document.querySelectorAll(".react-flow__edge");
      const hitPaths = document.querySelectorAll('path[stroke="transparent"]');
      const edgeLabels = document.querySelectorAll(".react-flow__edge text, .react-flow__edge div, .react-flow__edgelabel-renderer");
      return {
        edgeCount: edges.length,
        hasHitPaths: hitPaths.length > 0,
        hasEdgeRenderer: edgeLabels.length > 0
      };
    });
    console.log("RelationshipEdge verification on canvas:", edgeVerification);

    if (edgeVerification.edgeCount > 0) {
      console.log(`SUCCESS: RelationshipEdge rendered ${edgeVerification.edgeCount} custom edges!`);
    } else {
      console.error("FAIL: Expected edges on canvas, but found:", edgeVerification.edgeCount);
    }

    // Select the first edge to verify inspector details and waypoints
    console.log("Clicking edge hit path to select edge and open Inspector...");
    await page.evaluate(() => {
      const edgeHit = document.querySelector('path[stroke="transparent"]') || document.querySelector('.react-flow__edge path');
      if (edgeHit) {
        edgeHit.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      }
    });
    await delay(600);

    // Check inspector relation selector and routing controls
    const inspectorControls = await page.evaluate(() => {
      const selects = Array.from(document.querySelectorAll('select'));
      const hasRelationSelect = selects.some(s => s.innerHTML.includes("precedes") || s.innerHTML.includes("Relaterar till") || s.innerHTML.includes("association"));
      const routingButtons = Array.from(document.querySelectorAll('button')).filter(b => b.textContent && (b.textContent.includes("90°") || b.textContent.includes("Kurva")));
      return {
        hasRelationSelect,
        routingButtonsCount: routingButtons.length
      };
    });
    console.log("Inspector controls check for edge:", inspectorControls);

    if (inspectorControls.hasRelationSelect && inspectorControls.routingButtonsCount >= 2) {
      console.log("SUCCESS: Inspector rendered routing and relation controls for selected edge!");
    } else {
      console.error("FAIL: Expected edge inspector controls, but got:", inspectorControls);
    }

    await page.screenshot({ path: "screenshot_relationship_edge.png" });
    console.log("Saved screenshot: screenshot_relationship_edge.png");

    // Step 8: Testing APM Status Badges & Linking (Issue #19) and Architecture State (Issue #18)
    console.log("Step 8: Testing APM Status Badges & Linking (Issue #19) and Architecture State (Issue #18)...");

    // Check for 'Skiss' badge on unlinked application node
    const skissCheck = await page.evaluate(() => {
      const spans = Array.from(document.querySelectorAll(".react-flow__node span"));
      return spans.some(s => s.textContent && s.textContent.trim() === "Skiss");
    });
    console.log("Unlinked node 'Skiss' badge check:", skissCheck);

    if (skissCheck) {
      console.log("SUCCESS: Unlinked node rendered '[Skiss]' badge correctly!");
    } else {
      console.error("FAIL: Expected '[Skiss]' badge on unlinked node");
    }

    // Select the application node on canvas to open inspector and link to APM
    console.log("Selecting Applikation node to link to APM catalog in Inspector...");
    await page.evaluate(() => {
      const appNode = Array.from(document.querySelectorAll(".react-flow__node")).find(n => n.textContent && n.textContent.includes("Applikation"));
      if (appNode) {
        appNode.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      }
    });
    await delay(600);

    // Link the node to 'sys-1' in APM catalog
    console.log("Linking node to 'sys-1' in APM catalog dropdown...");
    await page.evaluate(() => {
      const selects = Array.from(document.querySelectorAll("aside select"));
      const apmSelect = selects.find(s => s.innerHTML.includes("sys-1") || s.innerHTML.includes("Kundportal"));
      if (apmSelect) {
        apmSelect.value = "sys-1";
        apmSelect.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });
    await delay(800);

    // Verify badge switched to 'APM'
    const apmBadgeCheck = await page.evaluate(() => {
      const spans = Array.from(document.querySelectorAll(".react-flow__node span"));
      return spans.some(s => s.textContent && s.textContent.includes("APM"));
    });
    console.log("Node 'APM' badge check after linking:", apmBadgeCheck);

    if (apmBadgeCheck) {
      console.log("SUCCESS: Node switched to '[APM]' badge after linking!");
    } else {
      console.error("FAIL: Expected '[APM]' badge on linked node");
    }

    // Test Architecture State & Lock Protection (Issue #18)
    console.log("Testing Architecture State & Review Status lock...");
    const stateCheckBefore = await page.evaluate(() => {
      const spans = Array.from(document.querySelectorAll("div.bg-slate-900 span"));
      return {
        hasTargetBadge: spans.some(s => s.textContent && s.textContent.includes("Målbild")),
        hasCurrentBadge: spans.some(s => s.textContent && s.textContent.includes("Nuläge"))
      };
    });
    console.log("Tab state badges check:", stateCheckBefore);

    // Set review status to 'reviewed' (Fastställd / Låst)
    await page.evaluate(() => {
      const selects = Array.from(document.querySelectorAll("div.bg-slate-900 select"));
      const reviewSelect = selects.find(s => s.innerHTML.includes("reviewed") || s.innerHTML.includes("Fastställd"));
      if (reviewSelect) {
        reviewSelect.value = "reviewed";
        reviewSelect.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });
    await delay(600);

    const lockCheck = await page.evaluate(() => {
      const text = document.body.innerText;
      return {
        hasLockIcon: Array.from(document.querySelectorAll("span")).some(s => s.textContent && s.textContent.includes("🔒")),
        hasLockBanner: text.includes("fastställd och granskad") || text.includes("skrivskyddat")
      };
    });
    console.log("Review lock status check:", lockCheck);

    if (lockCheck.hasLockIcon && lockCheck.hasLockBanner) {
      console.log("SUCCESS: Fastställd status locked the view and displayed lock banner!");
    } else {
      console.error("FAIL: Expected lock icon and banner, but got:", lockCheck);
    }

    await page.screenshot({ path: "screenshot_apm_docking_and_state.png" });
    console.log("Saved screenshot: screenshot_apm_docking_and_state.png");

    // Unlock page first so controls remain interactive
    await page.evaluate(() => {
      const selects = Array.from(document.querySelectorAll("div.bg-slate-900 select"));
      const reviewSelect = selects.find(s => s.innerHTML.includes("reviewed") || s.innerHTML.includes("Fastställd"));
      if (reviewSelect) {
        reviewSelect.value = "draft";
        reviewSelect.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });
    await delay(400);

    // Step 9: Testing Visual Overlays (Issue #24) and Traceability Matrix (Issue #15)
    console.log("Step 9: Testing Visual Overlays (Issue #24) and Traceability Matrix (Issue #15)...");

    // 1. Activate 'time' Visual Overlay
    console.log("Activating TIME-status visual overlay...");
    await page.evaluate(() => {
      const selects = Array.from(document.querySelectorAll("select"));
      const overlaySelect = selects.find(s => s.innerHTML.includes("TIME") || s.innerHTML.includes("time"));
      if (overlaySelect) {
        overlaySelect.value = "time";
        overlaySelect.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });
    await delay(800);

    // Check that floating legend appears
    const legendCheck = await page.evaluate(() => {
      const text = document.body.innerText;
      return {
        hasLegend: text.includes("TIME-Filter") || (text.includes("Invest") && text.includes("Eliminate"))
      };
    });
    console.log("Floating legend check:", legendCheck);

    if (legendCheck.hasLegend) {
      console.log("SUCCESS: Visual overlay activated and floating legend rendered!");
    } else {
      console.error("FAIL: Expected floating legend for TIME overlay");
    }

    // Reset overlay to standard
    await page.evaluate(() => {
      const selects = Array.from(document.querySelectorAll("select"));
      const overlaySelect = selects.find(s => s.innerHTML.includes("TIME") || s.innerHTML.includes("time"));
      if (overlaySelect) {
        overlaySelect.value = "standard";
        overlaySelect.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });
    await delay(400);

    // 2. Open Traceability & CRUD Matrix Modal (Issue #15)
    console.log("Opening Traceability & CRUD Matrix Modal...");
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("button")).find(b => b.textContent && b.textContent.includes("Matris"));
      if (btn) btn.click();
    });
    await delay(600);

    const matrixCheck = await page.evaluate(() => {
      const header = document.querySelector("h2");
      const hasTitle = header && header.textContent && header.textContent.includes("Spårbarhets- & CRUD-matris");
      const tabs = Array.from(document.querySelectorAll("button")).filter(b => b.textContent && (b.textContent.includes("CRUD") || b.textContent.includes("Förmågetäckning")));
      return {
        hasTitle: !!hasTitle,
        tabsCount: tabs.length
      };
    });
    console.log("Matrix modal check:", matrixCheck);

    if (matrixCheck.hasTitle && matrixCheck.tabsCount >= 3) {
      console.log("SUCCESS: Traceability Matrix modal rendered with perspective tabs!");
    } else {
      console.error("FAIL: Expected Matrix modal with tabs, but got:", matrixCheck);
    }

    await page.screenshot({ path: "screenshot_matrix_and_overlays.png" });
    console.log("Saved screenshot: screenshot_matrix_and_overlays.png");

    // Close matrix modal
    await page.evaluate(() => {
      const closeBtn = Array.from(document.querySelectorAll("button")).find(b => b.textContent && b.textContent.includes("Stäng"));
      if (closeBtn) closeBtn.click();
    });
    await delay(400);

    // Step 10: Testing APM Compare (Issue #16) and ApmChildren (Issue #17)
    console.log("Step 10: Testing APM Compare (Issue #16) and ApmChildren (Issue #17)...");

    // 1. Open APM Compare Modal (Issue #16)
    console.log("Opening APM Compare Modal...");
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("button")).find(b => b.textContent && b.textContent.includes("Jämför APM"));
      if (btn) btn.click();
    });
    await delay(600);

    const compareCheck = await page.evaluate(() => {
      const header = document.querySelector("h2");
      const hasTitle = header && header.textContent && header.textContent.includes("Jämför ritytan med APM");
      const text = document.body.innerText;
      return {
        hasTitle: !!hasTitle,
        hasStatus: text.includes("APM Lens är sanningen")
      };
    });
    console.log("APM Compare modal check:", compareCheck);

    if (compareCheck.hasTitle && compareCheck.hasStatus) {
      console.log("SUCCESS: APM Compare modal opened and compared board truth with APM!");
    } else {
      console.error("FAIL: Expected APM Compare modal, but got:", compareCheck);
    }

    // Close APM Compare modal
    await page.evaluate(() => {
      const closeBtn = Array.from(document.querySelectorAll("button")).find(b => b.textContent && b.textContent.includes("Stäng"));
      if (closeBtn) closeBtn.click();
    });
    await delay(400);

    // 2. Select an application node and expand children via ApmChildren (Issue #17)
    console.log("Testing ApmChildren (Sub-structures expansion)...");
    const countBeforeChildren = await page.evaluate(() => document.querySelectorAll(".react-flow__node").length);
    console.log("Node count before expanding children:", countBeforeChildren);

    // Select node on canvas
    await page.evaluate(() => {
      const appNode = Array.from(document.querySelectorAll(".react-flow__node")).find(n => n.textContent && n.textContent.includes("Kundportal"));
      if (appNode) {
        appNode.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      }
    });
    await delay(600);

    // Click 'Rita ut delstrukturer / delförmågor' in inspector
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("aside button")).find(b => b.textContent && b.textContent.includes("delstrukturer"));
      if (btn) btn.click();
    });
    await delay(600);

    // Verify ApmChildren modal opened and commit
    const childrenModalCheck = await page.evaluate(() => {
      const header = document.querySelector("h2");
      const hasTitle = header && header.textContent && header.textContent.includes("delstrukturer");
      const commitBtn = Array.from(document.querySelectorAll("button")).find(b => b.textContent && b.textContent.includes("Rita ut valda delar"));
      if (commitBtn) {
        commitBtn.click();
      }
      return { hasTitle: !!hasTitle, clickedCommit: !!commitBtn };
    });
    console.log("ApmChildren modal check & commit:", childrenModalCheck);
    await delay(1000);

    const countAfterChildren = await page.evaluate(() => document.querySelectorAll(".react-flow__node").length);
    console.log("Node count after expanding children:", countAfterChildren);

    if (countAfterChildren > countBeforeChildren) {
      console.log(`SUCCESS: ApmChildren expanded ${countAfterChildren - countBeforeChildren} new child nodes and composition edges!`);
    } else {
      console.error("FAIL: Expected node count to increase after expanding children, but stayed:", countAfterChildren);
    }

    await page.screenshot({ path: "screenshot_compare_and_children.png" });
    console.log("Saved screenshot: screenshot_compare_and_children.png");

    // Step 11: Testing Model Context Protocol (MCP) Server (Issue #9)
    console.log("Step 11: Testing Model Context Protocol (MCP) Server (Issue #9)...");

    // 1. Test MCP discovery endpoint (GET /api/mcp)
    const mcpDiscovery = await page.evaluate(async () => {
      const res = await fetch("http://localhost:8080/api/mcp");
      return res.json();
    });
    console.log("MCP discovery check:", mcpDiscovery);

    if (mcpDiscovery.status === "ok" && mcpDiscovery.toolsCount >= 8) {
      console.log(`SUCCESS: MCP discovery endpoint returned ${mcpDiscovery.toolsCount} registered tools!`);
    } else {
      console.error("FAIL: Expected MCP discovery endpoint with tools, but got:", mcpDiscovery);
    }

    // 2. Test JSON-RPC 2.0 initialize & tools/list
    const mcpInit = await page.evaluate(async () => {
      const res = await fetch("http://localhost:8080/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} })
      });
      return res.json();
    });
    console.log("MCP initialize check:", mcpInit);

    if (mcpInit.result?.serverInfo?.name === "free-ea-studio-mcp") {
      console.log("SUCCESS: MCP JSON-RPC initialize handshaked with free-ea-studio-mcp!");
    } else {
      console.error("FAIL: Expected MCP initialize response, but got:", mcpInit);
    }

    // 3. Test apply_spec via MCP tool call
    console.log("Executing 'apply_spec' via MCP JSON-RPC call...");
    const mcpApplySpec = await page.evaluate(async () => {
      const specPayload = {
        board: "MCP Autonom Tavla",
        page: { name: "Målbild Cloud Migration", architectureState: "target", reviewStatus: "draft" },
        lanes: [{ name: "DevOps Team", roleKind: "role", x: 40, y: 40, width: 800, height: 200 }],
        nodes: [
          { key: "ci", kind: "process", name: "CI/CD Pipeline", x: 80, y: 80 },
          { key: "app", kind: "application", name: "Kundportal", apm: "sys-1", x: 320, y: 80 }
        ],
        edges: [{ from: "ci", to: "app", kind: "serves", routing: "orthogonal" }]
      };

      const res = await fetch("http://localhost:8080/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: { name: "apply_spec", arguments: specPayload }
        })
      });
      return res.json();
    });
    console.log("MCP apply_spec result:", mcpApplySpec);

    let parsedSpecResult = null;
    try {
      parsedSpecResult = JSON.parse(mcpApplySpec.result?.content?.[0]?.text || "{}");
    } catch (e) {
      // ignore
    }

    if (parsedSpecResult?.changeId && parsedSpecResult?.nodesCount >= 2) {
      console.log(`SUCCESS: MCP apply_spec constructed canvas with changeId '${parsedSpecResult.changeId}' (${parsedSpecResult.nodesCount} nodes)!`);
    } else {
      console.error("FAIL: Expected valid apply_spec result, but got:", mcpApplySpec);
    }

    // 4. Test undo via MCP tool call
    if (parsedSpecResult?.changeId) {
      console.log("Testing 'undo' via MCP tool call...");
      const mcpUndo = await page.evaluate(async (changeId) => {
        const res = await fetch("http://localhost:8080/api/mcp", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 3,
            method: "tools/call",
            params: { name: "undo", arguments: { changeId } }
          })
        });
        return res.json();
      }, parsedSpecResult.changeId);
      console.log("MCP undo result:", mcpUndo);

      const parsedUndo = JSON.parse(mcpUndo.result?.content?.[0]?.text || "{}");
      if (parsedUndo.success) {
        console.log("SUCCESS: MCP successfully reverted the spec change via undo!");
      } else {
        console.error("FAIL: Expected successful undo, but got:", mcpUndo);
      }
    }

    // Step 12: Testing APM Lens Replacement Analysis (#20), Data Classification (#21), and Review Queue (#23)
    console.log("Step 12: Testing APM Lens Advanced Analysis & Governance (Issue #20, #21, #23)...");

    // 1. Switch header back to 'APM Lens'
    console.log("Switching view to APM Lens...");
    await page.evaluate(() => {
      const apmLensBtn = Array.from(document.querySelectorAll("button")).find(b => b.textContent && b.textContent.includes("APM Lens (Portfolio"));
      if (apmLensBtn) apmLensBtn.click();
    });
    await delay(1200);

    // 2. Test Replacement & TCO Analysis Tab (Issue #20)
    console.log("Navigating to 'Ersättning & TCO' tab...");
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("aside button")).find(b => b.textContent && b.textContent.includes("Ersättning"));
      if (btn) btn.click();
    });
    await delay(600);

    const replacementCheck = await page.evaluate(() => {
      const text = document.body.innerText;
      return {
        hasHeader: text.includes("Ersättnings- & Konsolideringsanalys"),
        hasCobol: text.includes("Gamla Reskontran"),
        hasSavings: text.toUpperCase().includes("BESPARING")
      };
    });
    console.log("Replacement analysis check:", replacementCheck);

    if (replacementCheck.hasHeader && replacementCheck.hasCobol && replacementCheck.hasSavings) {
      console.log("SUCCESS: Replacement Analysis tab rendered with TCO and candidate table!");
    } else {
      console.error("FAIL: Expected Replacement Analysis tab, but got:", replacementCheck);
    }

    // 3. Test Data Classification & Derived Security Tab (Issue #21)
    console.log("Navigating to 'Dataklassning & GDPR' tab...");
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("aside button")).find(b => b.textContent && b.textContent.includes("Dataklassning"));
      if (btn) btn.click();
    });
    await delay(600);

    const classificationCheck = await page.evaluate(() => {
      const text = document.body.innerText;
      return {
        hasHeader: text.includes("Dataklassning & Härledd Säkerhetsnivå"),
        hasRestricted: text.includes("RESTRICTED") || text.includes("Restricted"),
        hasEjBedömt: text.includes("Ej bedömt") || text.includes("Okunskap")
      };
    });
    console.log("Data classification check:", classificationCheck);

    if (classificationCheck.hasHeader && classificationCheck.hasRestricted && classificationCheck.hasEjBedömt) {
      console.log("SUCCESS: Data Classification tab dynamically derived system levels and verified 'Ej bedömt' for unknown systems!");
    } else {
      console.error("FAIL: Expected Data Classification tab, but got:", classificationCheck);
    }

    // 4. Test Human-in-the-Loop Review Queue Tab (Issue #23)
    console.log("Navigating to 'Granskningskö' tab...");
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("aside button")).find(b => b.textContent && b.textContent.includes("Granskningskö"));
      if (btn) btn.click();
    });
    await delay(600);

    const reviewCheckBefore = await page.evaluate(() => {
      const text = document.body.innerText;
      return {
        hasHeader: text.includes("Förslagsarbetsbänk & Granskningskö"),
        hasProposals: text.includes("GDPR Säkerhetsagent") && text.includes("Godkänn")
      };
    });
    console.log("Review queue check before decision:", reviewCheckBefore);

    // Accept first proposal
    console.log("Clicking 'Godkänn' on first agent proposal...");
    await page.evaluate(() => {
      const acceptBtn = Array.from(document.querySelectorAll("button")).find(b => b.textContent && b.textContent.trim() === "Godkänn");
      if (acceptBtn) acceptBtn.click();
    });
    await delay(600);

    // Switch filter to 'Godkända' to verify the accepted proposal
    await page.evaluate(() => {
      const godkandTab = Array.from(document.querySelectorAll("button")).find(b => b.textContent && b.textContent.trim() === "Godkända");
      if (godkandTab) godkandTab.click();
    });
    await delay(400);

    const reviewCheckAfter = await page.evaluate(() => {
      const text = document.body.innerText;
      return {
        hasAcceptedMessage: text.includes("Godkänt & Tillämpat")
      };
    });
    console.log("Review queue check after decision:", reviewCheckAfter);

    if (reviewCheckBefore.hasHeader && reviewCheckAfter.hasAcceptedMessage) {
      console.log("SUCCESS: Agent proposal was reviewed and accepted by architect!");
    } else {
      console.error("FAIL: Expected accepted proposal in review queue, but got:", reviewCheckAfter);
    }

    await page.screenshot({ path: "screenshot_apm_advanced_features.png" });
    console.log("Saved screenshot: screenshot_apm_advanced_features.png");

    // Step 13: Testing Obsolescence Risk (#25), Crowdsourced Enrichment (#26), and AI Executive Summary (#27)
    console.log("Step 13: Testing Obsolescence Risk (#25), Crowdsourced Enrichment (#26), and AI Executive Summary (#27)...");

    // 1. Test Obsolescence Risk & Component EOL (Issue #25 & #10)
    console.log("Navigating to 'Föråldringsrisk (EOL)' tab...");
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("aside button")).find(b => b.textContent && b.textContent.includes("Föråldringsrisk"));
      if (btn) btn.click();
    });
    await delay(600);

    const obsolescenceCheck = await page.evaluate(() => {
      const text = document.body.innerText;
      return {
        hasHeader: text.includes("Teknisk Föråldringsrisk"),
        hasJava: text.includes("Oracle Java SE"),
        hasNode: text.includes("Node.js Runtime"),
        hasEolStatus: text.toUpperCase().includes("PASSERAT EOL")
      };
    });
    console.log("Obsolescence risk check:", obsolescenceCheck);

    if (obsolescenceCheck.hasHeader && obsolescenceCheck.hasJava && obsolescenceCheck.hasEolStatus) {
      console.log("SUCCESS: Obsolescence Risk tab rendered with EOL component catalog and affected systems!");
    } else {
      console.error("FAIL: Expected Obsolescence Risk tab, but got:", obsolescenceCheck);
    }

    // 2. Test Crowdsourced Enrichment Modal (Issue #26)
    console.log("Navigating to 'EA Asset Catalog' to test Crowdsourced Enrichment...");
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("aside button")).find(b => b.textContent && b.textContent.includes("EA Asset Catalog"));
      if (btn) btn.click();
    });
    await delay(600);

    console.log("Opening Crowdsourced Enrichment Modal...");
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("button")).find(b => b.textContent && b.textContent.includes("Dela Berikningsformulär"));
      if (btn) btn.click();
    });
    await delay(600);

    const enrichModalCheck = await page.evaluate(() => {
      const text = document.body.innerText;
      return {
        hasTitle: text.includes("Berika registerinformation"),
        hasLink: text.includes("/enrich?sys=")
      };
    });
    console.log("Enrichment modal check:", enrichModalCheck);

    if (enrichModalCheck.hasTitle && enrichModalCheck.hasLink) {
      console.log("SUCCESS: Crowdsourced Enrichment modal opened with shareable team link!");
    } else {
      console.error("FAIL: Expected Crowdsourced Enrichment modal, but got:", enrichModalCheck);
    }

    // Close enrichment modal
    await page.evaluate(() => {
      const closeBtn = Array.from(document.querySelectorAll("button")).find(b => b.textContent && b.textContent.includes("Stäng"));
      if (closeBtn) closeBtn.click();
    });
    await delay(400);

    // 3. Test AI Executive Decision Summary Modal (Issue #27, #12, #13)
    console.log("Navigating to 'Transitioner & Scenarier' to test AI Executive Summary...");
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("aside button")).find(b => b.textContent && b.textContent.includes("Transitioner & Scenarier"));
      if (btn) btn.click();
    });
    await delay(600);

    console.log("Opening AI Executive Decision Summary Modal...");
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("button")).find(b => b.textContent && b.textContent.includes("AI-Beslutsunderlag"));
      if (btn) btn.click();
    });
    await delay(600);

    const aiSummaryCheck = await page.evaluate(() => {
      const text = document.body.innerText;
      return {
        hasTitle: text.includes("AI-Genererat Beslutsunderlag"),
        hasMaturity: text.includes("Mognadsgradsanalys") || text.includes("Nivå 1"),
        hasRoi: text.includes("Finansiell Kalkyl") || text.toUpperCase().includes("BESPARING"),
        hasAdr: text.includes("ADR-04") || text.includes("Arkitekturbeslut")
      };
    });
    console.log("AI Executive Summary modal check:", aiSummaryCheck);

    if (aiSummaryCheck.hasTitle && aiSummaryCheck.hasMaturity && aiSummaryCheck.hasAdr) {
      console.log("SUCCESS: AI Executive Summary rendered synthesized decision package with capability maturity and ADR!");
    } else {
      console.error("FAIL: Expected AI Executive Summary modal, but got:", aiSummaryCheck);
    }

    await page.screenshot({ path: "screenshot_final_showcase.png" });
    console.log("Saved screenshot: screenshot_final_showcase.png");

    // Close summary modal
    await page.evaluate(() => {
      const closeBtn = Array.from(document.querySelectorAll("button")).find(b => b.textContent && b.textContent.includes("Stäng"));
      if (closeBtn) closeBtn.click();
    });
    await delay(400);

  } catch (err) {
    console.error("Verification sequence failed:", err);
  } finally {
    await browser.close();
    console.log("=== COMPREHENSIVE AUTOMATED VERIFICATION FINISHED ===");
  }
})();
