import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

const scriptFile = fileURLToPath(import.meta.url);
const appRoot = path.resolve(path.dirname(scriptFile), "..");

/**
 * Wave 17–48 measured uncompressed initial synchronous JS baselines (KB = KiB)
 * and Wave 48 (Go-Live Performance, SEO & Resilience · 152-Guard [64 FE + 88 BE] Milestone) 17-route (100.0% of all Next.js App Router UI page entries,
 * ALL 17/17 routes < 825.0 KB, /preflight & /agent/workspace < 620.0 KB, / < 645.0 KB, and 16/17 routes < 670.0 KB!) anti-regression upper budgets:
 *   - /_global-error: < 586.0 KB
 *   - /agent/workspace, /preflight, /_not-found, /examples/bank-marketing: < 620.0 KB
 *   - /: < 645.0 KB
 *   - /login, /projects, /invites: < 650.0 KB
 *   - /knowledge, /chronicle: < 655.0 KB
 *   - /projects/[projectId]: < 660.0 KB
 *   - /explore, /services, /s/[token], /workspace: < 670.0 KB
 *   - /agent workstation: < 825.0 KB
 */
const ROUTE_SPECS = [
  { route: "/", appKey: "/page", htmlFile: "index.html", crmFile: "page_client-reference-manifest.js", baselineRawKb: 6389.0, wave18BaselineRawKb: 831.8, wave19BaselineRawKb: 831.9, wave20BaselineRawKb: 831.9, wave21BaselineRawKb: 832.3, wave22BaselineRawKb: 835.4, wave23BaselineRawKb: 837.7, wave24BaselineRawKb: 838.2, wave25BaselineRawKb: 838.5, wave26BaselineRawKb: 839.1, wave27BaselineRawKb: 839.2, wave28BaselineRawKb: 839.2, wave29BaselineRawKb: 803.5, wave30BaselineRawKb: 803.6, wave31BaselineRawKb: 760.0, wave32BaselineRawKb: 722.7, wave33BaselineRawKb: 722.8, wave34BaselineRawKb: 723.0, wave35BaselineRawKb: 723.1, wave36BaselineRawKb: 723.2, wave37BaselineRawKb: 723.7, wave38BaselineRawKb: 723.9, wave39BaselineRawKb: 717.4, wave40BaselineRawKb: 717.7, wave41BaselineRawKb: 718.0, wave42BaselineRawKb: 718.3, wave43BaselineRawKb: 647.0, wave44BaselineRawKb: 647.2, wave45BaselineRawKb: 647.4, wave48BaselineRawKb: 630.6, budgetRawKb: 645.0 },
  { route: "/login", appKey: "/login/page", htmlFile: "login.html", crmFile: "login/page_client-reference-manifest.js", baselineRawKb: 6348.5, wave18BaselineRawKb: 704.8, wave19BaselineRawKb: 704.8, wave20BaselineRawKb: 704.9, wave21BaselineRawKb: 705.3, wave22BaselineRawKb: 708.3, wave23BaselineRawKb: 710.7, wave24BaselineRawKb: 710.8, wave25BaselineRawKb: 711.1, wave26BaselineRawKb: 711.7, wave27BaselineRawKb: 711.9, wave28BaselineRawKb: 711.8, wave29BaselineRawKb: 711.5, wave30BaselineRawKb: 711.5, wave31BaselineRawKb: 685.5, wave32BaselineRawKb: 648.2, wave33BaselineRawKb: 648.3, wave34BaselineRawKb: 648.4, wave35BaselineRawKb: 648.5, wave36BaselineRawKb: 648.7, wave37BaselineRawKb: 649.1, wave38BaselineRawKb: 649.3, wave39BaselineRawKb: 647.8, wave40BaselineRawKb: 648.1, wave41BaselineRawKb: 648.4, wave42BaselineRawKb: 648.7, wave43BaselineRawKb: 649.0, wave44BaselineRawKb: 649.2, wave45BaselineRawKb: 649.6, wave48BaselineRawKb: 635.3, budgetRawKb: 650.0 },
  { route: "/explore", appKey: "/explore/page", htmlFile: "explore.html", crmFile: "explore/page_client-reference-manifest.js", baselineRawKb: 6579.8, wave18BaselineRawKb: 972.9, wave19BaselineRawKb: 973.0, wave20BaselineRawKb: 973.0, wave21BaselineRawKb: 973.4, wave22BaselineRawKb: 976.3, wave23BaselineRawKb: 978.6, wave24BaselineRawKb: 980.0, wave25BaselineRawKb: 980.3, wave26BaselineRawKb: 980.9, wave27BaselineRawKb: 981.0, wave28BaselineRawKb: 750.5, wave29BaselineRawKb: 750.2, wave30BaselineRawKb: 750.2, wave31BaselineRawKb: 706.7, wave32BaselineRawKb: 669.4, wave33BaselineRawKb: 669.4, wave34BaselineRawKb: 669.6, wave35BaselineRawKb: 669.7, wave36BaselineRawKb: 669.9, wave37BaselineRawKb: 670.3, wave38BaselineRawKb: 670.6, wave39BaselineRawKb: 664.0, wave40BaselineRawKb: 664.6, wave41BaselineRawKb: 665.0, wave42BaselineRawKb: 665.2, wave43BaselineRawKb: 665.5, wave44BaselineRawKb: 665.7, wave45BaselineRawKb: 665.8, wave48BaselineRawKb: 655.6, budgetRawKb: 670.0 },
  { route: "/services", appKey: "/services/page", htmlFile: "services.html", crmFile: "services/page_client-reference-manifest.js", baselineRawKb: 6354.4, wave18BaselineRawKb: 731.8, wave19BaselineRawKb: 731.8, wave20BaselineRawKb: 731.9, wave21BaselineRawKb: 732.2, wave22BaselineRawKb: 735.1, wave23BaselineRawKb: 737.5, wave24BaselineRawKb: 737.6, wave25BaselineRawKb: 737.9, wave26BaselineRawKb: 738.5, wave27BaselineRawKb: 738.6, wave28BaselineRawKb: 738.6, wave29BaselineRawKb: 738.3, wave30BaselineRawKb: 738.3, wave31BaselineRawKb: 712.3, wave32BaselineRawKb: 675.0, wave33BaselineRawKb: 675.0, wave34BaselineRawKb: 675.2, wave35BaselineRawKb: 675.3, wave36BaselineRawKb: 675.5, wave37BaselineRawKb: 675.9, wave38BaselineRawKb: 676.1, wave39BaselineRawKb: 674.6, wave40BaselineRawKb: 674.8, wave41BaselineRawKb: 675.2, wave42BaselineRawKb: 675.5, wave43BaselineRawKb: 675.8, wave44BaselineRawKb: 676.0, wave45BaselineRawKb: 676.3, wave48BaselineRawKb: 659.5, budgetRawKb: 670.0 },
  { route: "/projects", appKey: "/projects/page", htmlFile: "projects.html", crmFile: "projects/page_client-reference-manifest.js", baselineRawKb: 6326.8, wave18BaselineRawKb: 704.2, wave19BaselineRawKb: 704.2, wave20BaselineRawKb: 704.3, wave21BaselineRawKb: 704.7, wave22BaselineRawKb: 707.7, wave23BaselineRawKb: 710.1, wave24BaselineRawKb: 710.2, wave25BaselineRawKb: 710.5, wave26BaselineRawKb: 711.1, wave27BaselineRawKb: 711.3, wave28BaselineRawKb: 711.2, wave29BaselineRawKb: 710.9, wave30BaselineRawKb: 710.9, wave31BaselineRawKb: 684.9, wave32BaselineRawKb: 647.6, wave33BaselineRawKb: 647.6, wave34BaselineRawKb: 647.8, wave35BaselineRawKb: 647.9, wave36BaselineRawKb: 648.1, wave37BaselineRawKb: 648.5, wave38BaselineRawKb: 648.7, wave39BaselineRawKb: 647.2, wave40BaselineRawKb: 647.5, wave41BaselineRawKb: 647.8, wave42BaselineRawKb: 648.1, wave43BaselineRawKb: 648.4, wave44BaselineRawKb: 648.6, wave45BaselineRawKb: 649.0, wave48BaselineRawKb: 632.4, budgetRawKb: 650.0 },
  { route: "/projects/[projectId]", appKey: "/projects/[projectId]/page", htmlFile: null, crmFile: "projects/[projectId]/page_client-reference-manifest.js", baselineRawKb: null, wave18BaselineRawKb: null, wave19BaselineRawKb: null, wave20BaselineRawKb: null, wave21BaselineRawKb: null, wave22BaselineRawKb: null, wave23BaselineRawKb: null, wave24BaselineRawKb: null, wave25BaselineRawKb: null, wave26BaselineRawKb: null, wave27BaselineRawKb: null, wave28BaselineRawKb: null, wave29BaselineRawKb: 1913.0, wave30BaselineRawKb: 714.6, wave31BaselineRawKb: 695.9, wave32BaselineRawKb: 658.6, wave33BaselineRawKb: 658.7, wave34BaselineRawKb: 658.8, wave35BaselineRawKb: 658.9, wave36BaselineRawKb: 659.1, wave37BaselineRawKb: 669.8, wave38BaselineRawKb: 670.1, wave39BaselineRawKb: 673.5, wave40BaselineRawKb: 673.8, wave41BaselineRawKb: 674.1, wave42BaselineRawKb: 664.1, wave43BaselineRawKb: 664.4, wave44BaselineRawKb: 664.6, wave45BaselineRawKb: 663.9, wave48BaselineRawKb: 641.2, budgetRawKb: 660.0 },
  { route: "/knowledge", appKey: "/knowledge/page", htmlFile: "knowledge.html", crmFile: "knowledge/page_client-reference-manifest.js", baselineRawKb: null, wave18BaselineRawKb: null, wave19BaselineRawKb: null, wave20BaselineRawKb: null, wave21BaselineRawKb: 1458.3, wave22BaselineRawKb: 1461.4, wave23BaselineRawKb: 1205.7, wave24BaselineRawKb: 715.3, wave25BaselineRawKb: 715.6, wave26BaselineRawKb: 716.2, wave27BaselineRawKb: 716.3, wave28BaselineRawKb: 716.3, wave29BaselineRawKb: 715.9, wave30BaselineRawKb: 716.0, wave31BaselineRawKb: 691.8, wave32BaselineRawKb: 654.5, wave33BaselineRawKb: 654.6, wave34BaselineRawKb: 654.7, wave35BaselineRawKb: 654.8, wave36BaselineRawKb: 655.1, wave37BaselineRawKb: 655.5, wave38BaselineRawKb: 655.8, wave39BaselineRawKb: 654.2, wave40BaselineRawKb: 654.5, wave41BaselineRawKb: 654.8, wave42BaselineRawKb: 655.1, wave43BaselineRawKb: 655.4, wave44BaselineRawKb: 655.6, wave45BaselineRawKb: 656.0, wave48BaselineRawKb: 639.4, budgetRawKb: 655.0 },
  { route: "/preflight", appKey: "/preflight/page", htmlFile: "preflight.html", crmFile: "preflight/page_client-reference-manifest.js", baselineRawKb: null, wave18BaselineRawKb: null, wave19BaselineRawKb: null, wave20BaselineRawKb: null, wave21BaselineRawKb: 898.9, wave22BaselineRawKb: 901.9, wave23BaselineRawKb: 904.3, wave24BaselineRawKb: 904.4, wave25BaselineRawKb: 904.8, wave26BaselineRawKb: 905.4, wave27BaselineRawKb: 905.5, wave28BaselineRawKb: 905.5, wave29BaselineRawKb: 720.2, wave30BaselineRawKb: 720.3, wave31BaselineRawKb: 694.3, wave32BaselineRawKb: 657.0, wave33BaselineRawKb: 657.0, wave34BaselineRawKb: 657.2, wave35BaselineRawKb: 657.3, wave36BaselineRawKb: 657.5, wave37BaselineRawKb: 661.6, wave38BaselineRawKb: 661.9, wave39BaselineRawKb: 655.4, wave40BaselineRawKb: 655.7, wave41BaselineRawKb: 663.3, wave42BaselineRawKb: 665.1, wave43BaselineRawKb: 669.2, wave44BaselineRawKb: 676.3, wave45BaselineRawKb: 615.0, wave48BaselineRawKb: 604.4, budgetRawKb: 620.0 },
  { route: "/chronicle", appKey: "/chronicle/page", htmlFile: "chronicle.html", crmFile: "chronicle/page_client-reference-manifest.js", baselineRawKb: null, wave18BaselineRawKb: null, wave19BaselineRawKb: null, wave20BaselineRawKb: null, wave21BaselineRawKb: null, wave22BaselineRawKb: null, wave23BaselineRawKb: null, wave24BaselineRawKb: null, wave25BaselineRawKb: null, wave26BaselineRawKb: null, wave27BaselineRawKb: null, wave28BaselineRawKb: 739.6, wave29BaselineRawKb: 739.2, wave30BaselineRawKb: 739.3, wave31BaselineRawKb: 695.8, wave32BaselineRawKb: 658.5, wave33BaselineRawKb: 658.5, wave34BaselineRawKb: 658.7, wave35BaselineRawKb: 658.7, wave36BaselineRawKb: 658.9, wave37BaselineRawKb: 659.3, wave38BaselineRawKb: 659.6, wave39BaselineRawKb: 653.1, wave40BaselineRawKb: 653.4, wave41BaselineRawKb: 653.7, wave42BaselineRawKb: 654.0, wave43BaselineRawKb: 654.3, wave44BaselineRawKb: 654.5, wave45BaselineRawKb: 654.6, wave48BaselineRawKb: 637.8, budgetRawKb: 655.0 },
  { route: "/invites", appKey: "/invites/page", htmlFile: "invites.html", crmFile: "invites/page_client-reference-manifest.js", baselineRawKb: null, wave18BaselineRawKb: null, wave19BaselineRawKb: null, wave20BaselineRawKb: null, wave21BaselineRawKb: null, wave22BaselineRawKb: null, wave23BaselineRawKb: null, wave24BaselineRawKb: null, wave25BaselineRawKb: null, wave26BaselineRawKb: null, wave27BaselineRawKb: null, wave28BaselineRawKb: 712.1, wave29BaselineRawKb: 711.8, wave30BaselineRawKb: 711.9, wave31BaselineRawKb: 685.8, wave32BaselineRawKb: 648.5, wave33BaselineRawKb: 648.6, wave34BaselineRawKb: 648.7, wave35BaselineRawKb: 648.8, wave36BaselineRawKb: 649.0, wave37BaselineRawKb: 649.4, wave38BaselineRawKb: 649.6, wave39BaselineRawKb: 648.1, wave40BaselineRawKb: 648.4, wave41BaselineRawKb: 648.7, wave42BaselineRawKb: 649.0, wave43BaselineRawKb: 649.3, wave44BaselineRawKb: 649.5, wave45BaselineRawKb: 649.9, wave48BaselineRawKb: 633.3, budgetRawKb: 650.0 },
  { route: "/examples/bank-marketing", appKey: "/examples/bank-marketing/page", htmlFile: "examples/bank-marketing.html", crmFile: "examples/bank-marketing/page_client-reference-manifest.js", baselineRawKb: null, wave18BaselineRawKb: null, wave19BaselineRawKb: null, wave20BaselineRawKb: null, wave21BaselineRawKb: null, wave22BaselineRawKb: null, wave23BaselineRawKb: null, wave24BaselineRawKb: null, wave25BaselineRawKb: null, wave26BaselineRawKb: null, wave27BaselineRawKb: null, wave28BaselineRawKb: 6080.6, wave29BaselineRawKb: 700.3, wave30BaselineRawKb: 700.4, wave31BaselineRawKb: 656.8, wave32BaselineRawKb: 619.5, wave33BaselineRawKb: 619.6, wave34BaselineRawKb: 619.7, wave35BaselineRawKb: 619.8, wave36BaselineRawKb: 620.0, wave37BaselineRawKb: 620.5, wave38BaselineRawKb: 620.7, wave39BaselineRawKb: 614.2, wave40BaselineRawKb: 614.5, wave41BaselineRawKb: 614.8, wave42BaselineRawKb: 615.1, wave43BaselineRawKb: 615.4, wave44BaselineRawKb: 615.6, wave45BaselineRawKb: 615.7, wave48BaselineRawKb: 605.2, budgetRawKb: 620.0 },
  { route: "/s/[token]", appKey: "/s/[token]/page", htmlFile: null, crmFile: "s/[token]/page_client-reference-manifest.js", baselineRawKb: null, wave18BaselineRawKb: null, wave19BaselineRawKb: null, wave20BaselineRawKb: null, wave21BaselineRawKb: null, wave22BaselineRawKb: null, wave23BaselineRawKb: null, wave24BaselineRawKb: null, wave25BaselineRawKb: null, wave26BaselineRawKb: null, wave27BaselineRawKb: null, wave28BaselineRawKb: null, wave29BaselineRawKb: 738.0, wave30BaselineRawKb: 738.1, wave31BaselineRawKb: 694.5, wave32BaselineRawKb: 657.2, wave33BaselineRawKb: 657.3, wave34BaselineRawKb: 657.5, wave35BaselineRawKb: 657.6, wave36BaselineRawKb: 657.7, wave37BaselineRawKb: 658.2, wave38BaselineRawKb: 658.4, wave39BaselineRawKb: 651.9, wave40BaselineRawKb: 652.5, wave41BaselineRawKb: 652.8, wave42BaselineRawKb: 653.1, wave43BaselineRawKb: 653.4, wave44BaselineRawKb: 653.5, wave45BaselineRawKb: 653.7, wave48BaselineRawKb: 657.2, budgetRawKb: 670.0 },
  { route: "/_not-found", appKey: "/_not-found/page", htmlFile: "_not-found.html", crmFile: "_not-found/page_client-reference-manifest.js", baselineRawKb: null, wave18BaselineRawKb: null, wave19BaselineRawKb: null, wave20BaselineRawKb: null, wave21BaselineRawKb: 689.8, wave22BaselineRawKb: 692.8, wave23BaselineRawKb: 695.2, wave24BaselineRawKb: 695.3, wave25BaselineRawKb: 695.6, wave26BaselineRawKb: 696.2, wave27BaselineRawKb: 696.3, wave28BaselineRawKb: 696.3, wave29BaselineRawKb: 695.9, wave30BaselineRawKb: 696.0, wave31BaselineRawKb: 652.4, wave32BaselineRawKb: 615.1, wave33BaselineRawKb: 615.2, wave34BaselineRawKb: 615.3, wave35BaselineRawKb: 615.4, wave36BaselineRawKb: 615.6, wave37BaselineRawKb: 616.0, wave38BaselineRawKb: 616.3, wave39BaselineRawKb: 609.8, wave40BaselineRawKb: 610.1, wave41BaselineRawKb: 610.4, wave42BaselineRawKb: 610.7, wave43BaselineRawKb: 611.0, wave44BaselineRawKb: 611.2, wave45BaselineRawKb: 611.3, wave48BaselineRawKb: 600.8, budgetRawKb: 620.0 },
  { route: "/_global-error", appKey: "/_global-error/page", htmlFile: "_global-error.html", crmFile: "_global-error/page_client-reference-manifest.js", baselineRawKb: null, wave18BaselineRawKb: null, wave19BaselineRawKb: null, wave20BaselineRawKb: null, wave21BaselineRawKb: null, wave22BaselineRawKb: null, wave23BaselineRawKb: null, wave24BaselineRawKb: null, wave25BaselineRawKb: null, wave26BaselineRawKb: null, wave27BaselineRawKb: null, wave28BaselineRawKb: null, wave29BaselineRawKb: 567.5, wave30BaselineRawKb: 567.6, wave31BaselineRawKb: 567.6, wave32BaselineRawKb: 567.7, wave33BaselineRawKb: 567.8, wave34BaselineRawKb: 567.9, wave35BaselineRawKb: 568.0, wave36BaselineRawKb: 568.2, wave37BaselineRawKb: 568.6, wave38BaselineRawKb: 568.9, wave39BaselineRawKb: 569.0, wave40BaselineRawKb: 569.3, wave41BaselineRawKb: 569.6, wave42BaselineRawKb: 569.9, wave43BaselineRawKb: 570.1, wave44BaselineRawKb: 570.3, wave45BaselineRawKb: 570.5, wave48BaselineRawKb: 570.9, budgetRawKb: 586.0 },
  { route: "/agent/workspace", appKey: "/agent/workspace/page", htmlFile: "agent/workspace.html", crmFile: "agent/workspace/page_client-reference-manifest.js", baselineRawKb: null, wave18BaselineRawKb: null, wave19BaselineRawKb: null, wave20BaselineRawKb: null, wave21BaselineRawKb: null, wave22BaselineRawKb: null, wave23BaselineRawKb: null, wave24BaselineRawKb: null, wave25BaselineRawKb: null, wave26BaselineRawKb: null, wave27BaselineRawKb: null, wave28BaselineRawKb: 804.0, wave29BaselineRawKb: 803.7, wave30BaselineRawKb: 803.7, wave31BaselineRawKb: 777.7, wave32BaselineRawKb: 740.4, wave33BaselineRawKb: 740.4, wave34BaselineRawKb: 740.6, wave35BaselineRawKb: 740.7, wave36BaselineRawKb: 741.4, wave37BaselineRawKb: 742.0, wave38BaselineRawKb: 742.2, wave39BaselineRawKb: 735.7, wave40BaselineRawKb: 736.4, wave41BaselineRawKb: 736.7, wave42BaselineRawKb: 614.3, wave43BaselineRawKb: 614.6, wave44BaselineRawKb: 614.7, wave45BaselineRawKb: 614.9, wave48BaselineRawKb: 604.3, budgetRawKb: 620.0 },
  { route: "/workspace", appKey: "/workspace/page", htmlFile: "workspace.html", crmFile: "workspace/page_client-reference-manifest.js", baselineRawKb: 6620.7, wave18BaselineRawKb: 2139.7, wave19BaselineRawKb: 2139.7, wave20BaselineRawKb: 2037.2, wave21BaselineRawKb: 1089.7, wave22BaselineRawKb: 1092.7, wave23BaselineRawKb: 1095.1, wave24BaselineRawKb: 1063.2, wave25BaselineRawKb: 1051.4, wave26BaselineRawKb: 990.0, wave27BaselineRawKb: 956.6, wave28BaselineRawKb: 956.6, wave29BaselineRawKb: 956.2, wave30BaselineRawKb: 956.3, wave31BaselineRawKb: 894.8, wave32BaselineRawKb: 857.5, wave33BaselineRawKb: 832.7, wave34BaselineRawKb: 832.9, wave35BaselineRawKb: 833.0, wave36BaselineRawKb: 833.2, wave37BaselineRawKb: 810.0, wave38BaselineRawKb: 783.5, wave39BaselineRawKb: 776.8, wave40BaselineRawKb: 754.5, wave41BaselineRawKb: 689.1, wave42BaselineRawKb: 674.0, wave43BaselineRawKb: 674.3, wave44BaselineRawKb: 674.4, wave45BaselineRawKb: 674.8, wave48BaselineRawKb: 657.9, budgetRawKb: 670.0 },
  { route: "/agent", appKey: "/agent/page", htmlFile: "agent.html", crmFile: "agent/page_client-reference-manifest.js", baselineRawKb: 9135.6, wave18BaselineRawKb: 6731.3, wave19BaselineRawKb: 6589.0, wave20BaselineRawKb: 6509.1, wave21BaselineRawKb: 2445.4, wave22BaselineRawKb: 2448.6, wave23BaselineRawKb: 2147.7, wave24BaselineRawKb: 2045.6, wave25BaselineRawKb: 1878.6, wave26BaselineRawKb: 1823.5, wave27BaselineRawKb: 1793.0, wave28BaselineRawKb: 1745.6, wave29BaselineRawKb: 1732.5, wave30BaselineRawKb: 1691.8, wave31BaselineRawKb: 1652.0, wave32BaselineRawKb: 1580.3, wave33BaselineRawKb: 1427.1, wave34BaselineRawKb: 1341.9, wave35BaselineRawKb: 1248.4, wave36BaselineRawKb: 1138.9, wave37BaselineRawKb: 1085.1, wave38BaselineRawKb: 1008.6, wave39BaselineRawKb: 988.8, wave40BaselineRawKb: 968.7, wave41BaselineRawKb: 950.3, wave42BaselineRawKb: 919.5, wave43BaselineRawKb: 863.7, wave44BaselineRawKb: 847.4, wave45BaselineRawKb: 831.9, wave48BaselineRawKb: 809.5, budgetRawKb: 825.0 },
];

function parseArgs(argv) {
  let nextDir = path.resolve(appRoot, ".next");
  let reportOnly = false;
  let selfTest = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--report-only") {
      reportOnly = true;
    } else if (arg === "--self-test") {
      selfTest = true;
    } else if (arg === "--next-dir" && argv[i + 1]) {
      nextDir = path.resolve(argv[i + 1]);
      i += 1;
    }
  }
  return { nextDir, reportOnly, selfTest };
}

function makeSyntheticNextFixture(sizesKb, extraUntrackedCrm = false) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "evix-bundle-budget-selftest-"));
  const chunksDir = path.join(dir, "static", "chunks");
  const serverAppDir = path.join(dir, "server", "app");
  fs.mkdirSync(chunksDir, { recursive: true });
  fs.mkdirSync(serverAppDir, { recursive: true });

  const sharedRel = "static/chunks/main-shared.js";
  fs.writeFileSync(path.join(dir, sharedRel), "x".repeat(200 * 1024));
  fs.writeFileSync(
    path.join(dir, "build-manifest.json"),
    JSON.stringify({ polyfillFiles: [], rootMainFiles: [sharedRel], pages: {} }),
  );

  for (const spec of ROUTE_SPECS) {
    const totalKb = sizesKb[spec.route];
    const pageBytes = Math.max(1024, Math.round((totalKb - 200) * 1024));
    const crmDir = path.dirname(spec.crmFile);
    const chunkSubdir = crmDir === "." ? "app" : `app/${crmDir}`;
    const diskChunkRel = `static/chunks/${chunkSubdir}/page-test.js`;
    const diskChunkFull = path.join(dir, diskChunkRel);
    fs.mkdirSync(path.dirname(diskChunkFull), { recursive: true });
    fs.writeFileSync(diskChunkFull, "a".repeat(pageBytes));

    // Next.js URL-encodes dynamic bracket segments ([projectId], [token]) in manifest chunk URLs.
    const encodedChunkRel = diskChunkRel
      .split("/")
      .map((seg) => encodeURIComponent(seg))
      .join("/");

    const crmOutPath = path.join(serverAppDir, spec.crmFile);
    fs.mkdirSync(path.dirname(crmOutPath), { recursive: true });
    const crmPayload = {
      clientModules: {
        [`synthetic:${spec.appKey}`]: {
          id: spec.appKey,
          name: "*",
          chunks: [encodedChunkRel],
          async: false,
        },
      },
    };
    fs.writeFileSync(
      crmOutPath,
      `globalThis.__RSC_MANIFEST=(globalThis.__RSC_MANIFEST||{});globalThis.__RSC_MANIFEST[${JSON.stringify(spec.appKey)}]=${JSON.stringify(crmPayload)};\n`,
    );

    if (spec.htmlFile) {
      const htmlOutPath = path.join(serverAppDir, spec.htmlFile);
      fs.mkdirSync(path.dirname(htmlOutPath), { recursive: true });
      fs.writeFileSync(
        htmlOutPath,
        `<!doctype html><html><head><script src="/_next/${sharedRel}"></script><script src="/_next/${encodedChunkRel}"></script></head><body></body></html>`,
      );
    }
  }

  if (extraUntrackedCrm) {
    const roguePath = path.join(serverAppDir, "rogue-untracked", "page_client-reference-manifest.js");
    fs.mkdirSync(path.dirname(roguePath), { recursive: true });
    fs.writeFileSync(roguePath, "globalThis.__RSC_MANIFEST={};\n");
  }

  return dir;
}

function runSelfTest() {
  const passSizes = {
    "/": 630.6,
    "/login": 635.3,
    "/explore": 655.6,
    "/services": 659.5,
    "/projects": 632.4,
    "/projects/[projectId]": 641.2,
    "/knowledge": 639.4,
    "/preflight": 604.4,
    "/chronicle": 637.8,
    "/invites": 633.3,
    "/examples/bank-marketing": 605.2,
    "/s/[token]": 657.2,
    "/_not-found": 600.8,
    "/_global-error": 570.9,
    "/agent/workspace": 604.3,
    "/workspace": 657.9,
    "/agent": 809.5,
  };
  const passDir = makeSyntheticNextFixture(passSizes, false);
  const failDir = makeSyntheticNextFixture(
    {
      ...passSizes,
      "/": 660.0,
      "/preflight": 637.0,
      "/workspace": 683.0,
      "/agent": 847.4,
    },
    true,
  );
  try {
    const passOut = JSON.parse(
      execFileSync(process.execPath, [scriptFile, "--next-dir", passDir], { encoding: "utf8" }),
    );
    assert.equal(passOut.status, "pass");
    assert.equal(passOut.enforced, true);
    assert.equal(passOut.routeCount, 17);
    assert.equal(passOut.allSeventeenRoutesSub825Kb, true);
    assert.equal(passOut.allSeventeenRoutesSub844Kb, true);
    assert.equal(passOut.allSeventeenRoutesSub860Kb, true);
    assert.equal(passOut.allSeventeenRoutesSub900Kb, true);
    assert.equal(passOut.allSeventeenRoutesSub946Kb, true);
    assert.equal(passOut.allSeventeenRoutesSub960Kb, true);
    assert.equal(passOut.allSeventeenRoutesSub975Kb, true);
    assert.equal(passOut.allSeventeenRoutesSub1000Kb, true);
    assert.equal(passOut.allSeventeenRoutesSub1024Kb, true);
    assert.equal(passOut.agentSub825Kb, true);
    assert.equal(passOut.agentSub844Kb, true);
    assert.equal(passOut.agentSub860Kb, true);
    assert.equal(passOut.agentSub900Kb, true);
    assert.equal(passOut.agentSub946Kb, true);
    assert.equal(passOut.agentSub960Kb, true);
    assert.equal(passOut.agentSub975Kb, true);
    assert.equal(passOut.agentSub1000Kb, true);
    assert.equal(passOut.agentSub1024Kb, true);
    assert.equal(passOut.agentSub1100Kb, true);
    assert.equal(passOut.agentSub1200Kb, true);
    assert.equal(passOut.agentSub1300Kb, true);
    assert.equal(passOut.agentSub1385Kb, true);
    assert.equal(passOut.agentSub1400Kb, true);
    assert.equal(passOut.agentSub1500Kb, true);
    assert.equal(passOut.agentSub1600Kb, true);
    assert.equal(passOut.preflightSub620Kb, true);
    assert.equal(passOut.preflightSub635Kb, true);
    assert.equal(passOut.preflightSub645Kb, true);
    assert.equal(passOut.homeSub645Kb, true);
    assert.equal(passOut.homeSub658Kb, true);
    assert.equal(passOut.homeSub662Kb, true);
    assert.equal(passOut.homeSub700Kb, true);
    assert.equal(passOut.agentWorkspaceSub620Kb, true);
    assert.equal(passOut.agentWorkspaceSub630Kb, true);
    assert.equal(passOut.agentWorkspaceSub640Kb, true);
    assert.equal(passOut.agentWorkspaceSub710Kb, true);
    assert.equal(passOut.workspaceSub670Kb, true);
    assert.equal(passOut.workspaceSub682Kb, true);
    assert.equal(passOut.workspaceSub684Kb, true);
    assert.equal(passOut.workspaceSub688Kb, true);
    assert.equal(passOut.workspaceSub695Kb, true);
    assert.equal(passOut.workspaceSub752Kb, true);
    assert.equal(passOut.workspaceSub782Kb, true);
    assert.equal(passOut.workspaceSub792Kb, true);
    assert.equal(passOut.workspaceSub800Kb, true);
    assert.equal(passOut.workspaceSub818Kb, true);
    assert.equal(passOut.sixteenOfSeventeenSub660Kb, true);
    assert.equal(passOut.sixteenOfSeventeenSub670Kb, true);
    assert.equal(passOut.sixteenOfSeventeenSub682Kb, true);
    assert.equal(passOut.sixteenOfSeventeenSub684Kb, true);
    assert.equal(passOut.sixteenOfSeventeenSub700Kb, true);
    assert.equal(passOut.sixteenOfSeventeenSub735Kb, true);
    assert.equal(passOut.sixteenOfSeventeenSub800Kb, true);
    assert.equal(passOut.sixteenOfSeventeenSub900Kb, true);
    assert.equal(passOut.sixteenOfSeventeenSub1Mb, true);
    assert.equal(passOut.wave17BenchmarkedRouteCount, 7);
    assert.equal(passOut.crmCoverage.complete, true);
    assert.equal(passOut.crmCoverage.expectedCount, 17);
    assert.equal(passOut.crmCoverage.discoveredCount, 17);
    assert.equal(passOut.violations.length, 0);

    const failRes = spawnSync(process.execPath, [scriptFile, "--next-dir", failDir], { encoding: "utf8" });
    assert.equal(failRes.status, 1);
    const failOut = JSON.parse(failRes.stdout);
    assert.equal(failOut.status, "fail");
    assert.equal(failOut.allSeventeenRoutesSub825Kb, false);
    assert.equal(failOut.allSeventeenRoutesSub844Kb, false);
    assert.equal(failOut.agentSub825Kb, false);
    assert.equal(failOut.agentSub844Kb, false);
    assert.equal(failOut.preflightSub620Kb, false);
    assert.equal(failOut.preflightSub635Kb, false);
    assert.equal(failOut.homeSub645Kb, false);
    assert.equal(failOut.homeSub658Kb, false);
    assert.equal(failOut.workspaceSub670Kb, false);
    assert.equal(failOut.workspaceSub682Kb, false);
    assert.equal(failOut.sixteenOfSeventeenSub660Kb, false);
    assert.equal(failOut.sixteenOfSeventeenSub670Kb, false);
    assert.equal(failOut.sixteenOfSeventeenSub682Kb, false);
    assert.equal(failOut.crmCoverage.complete, false);
    assert.deepEqual(failOut.crmCoverage.untrackedPageCrms, [
      "rogue-untracked/page_client-reference-manifest.js",
    ]);
    assert.deepEqual(
      failOut.violations.map((v) => v.route),
      ["/", "/preflight", "/workspace", "/agent", "__crm_coverage_invariant__"],
    );
    console.log(
      JSON.stringify(
        {
          status: "pass",
          mode: "self-test",
          routeCount: 17,
          crmCoverageComplete: true,
          allSeventeenRoutesSub825Kb: true,
          allSeventeenRoutesSub844Kb: true,
          allSeventeenRoutesSub860Kb: true,
          allSeventeenRoutesSub900Kb: true,
          allSeventeenRoutesSub946Kb: true,
          allSeventeenRoutesSub960Kb: true,
          allSeventeenRoutesSub975Kb: true,
          allSeventeenRoutesSub1000Kb: true,
          allSeventeenRoutesSub1024Kb: true,
          agentSub825Kb: true,
          agentSub844Kb: true,
          agentSub860Kb: true,
          agentSub900Kb: true,
          agentSub946Kb: true,
          agentSub960Kb: true,
          agentSub975Kb: true,
          agentSub1000Kb: true,
          agentSub1024Kb: true,
          agentSub1100Kb: true,
          agentSub1200Kb: true,
          agentSub1300Kb: true,
          agentSub1385Kb: true,
          agentSub1400Kb: true,
          agentSub1500Kb: true,
          agentSub1600Kb: true,
          preflightSub620Kb: true,
          preflightSub635Kb: true,
          preflightSub645Kb: true,
          homeSub645Kb: true,
          homeSub658Kb: true,
          homeSub662Kb: true,
          homeSub700Kb: true,
          agentWorkspaceSub620Kb: true,
          agentWorkspaceSub630Kb: true,
          agentWorkspaceSub640Kb: true,
          agentWorkspaceSub710Kb: true,
          workspaceSub670Kb: true,
          workspaceSub682Kb: true,
          workspaceSub684Kb: true,
          workspaceSub688Kb: true,
          workspaceSub695Kb: true,
          workspaceSub752Kb: true,
          workspaceSub782Kb: true,
          workspaceSub792Kb: true,
          workspaceSub800Kb: true,
          workspaceSub818Kb: true,
          sixteenOfSeventeenSub660Kb: true,
          sixteenOfSeventeenSub670Kb: true,
          sixteenOfSeventeenSub682Kb: true,
          sixteenOfSeventeenSub684Kb: true,
          sixteenOfSeventeenSub700Kb: true,
          sixteenOfSeventeenSub735Kb: true,
          sixteenOfSeventeenSub800Kb: true,
          sixteenOfSeventeenSub900Kb: true,
          sixteenOfSeventeenSub1Mb: true,
          preflightBudgetRawKb: 620.0,
          homeBudgetRawKb: 645.0,
          agentWorkspaceBudgetRawKb: 620.0,
          workspaceBudgetRawKb: 670.0,
          agentBudgetRawKb: 825.0,
        },
        null,
        2,
      ),
    );
  } finally {
    fs.rmSync(passDir, { recursive: true, force: true });
    fs.rmSync(failDir, { recursive: true, force: true });
  }
}

function readJsonIfExists(filePath) {
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function normalizeChunkRel(raw) {
  if (typeof raw !== "string") return "";
  const stripped = raw.replace(/^\/?_next\//, "").replace(/^\/+/, "").split("?")[0];
  let clean = stripped;
  try {
    clean = decodeURIComponent(stripped);
  } catch {
    clean = stripped;
  }
  return clean.startsWith("static/") && clean.endsWith(".js") ? clean : "";
}

function extractHtmlSyncScripts(htmlPath) {
  if (!fs.existsSync(htmlPath)) return null;
  const html = fs.readFileSync(htmlPath, "utf8");
  const scripts = [];
  const seen = new Set();
  const scriptRe = /<script\b[^>]*\bsrc=["']\/_next\/(static\/[^"'<>]+\.js)["'][^>]*>/gi;
  let match = scriptRe.exec(html);
  while (match !== null) {
    const rel = normalizeChunkRel(match[1]);
    if (rel && !seen.has(rel)) {
      seen.add(rel);
      scripts.push(rel);
    }
    match = scriptRe.exec(html);
  }
  return scripts.length > 0 ? scripts : null;
}

function extractClientRefManifestChunks(crmPath, appKey) {
  if (!fs.existsSync(crmPath)) return null;
  const raw = fs.readFileSync(crmPath, "utf8");
  const assignMatch = /=\s*(\{[\s\S]*\})\s*;?\s*$/.exec(raw);
  if (!assignMatch) return null;
  const parsed = JSON.parse(assignMatch[1]);
  const chunks = [];
  const seen = new Set();

  if (parsed && typeof parsed.entryJSFiles === "object" && parsed.entryJSFiles !== null) {
    for (const list of Object.values(parsed.entryJSFiles)) {
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        const rel = normalizeChunkRel(item);
        if (rel && !seen.has(rel)) {
          seen.add(rel);
          chunks.push(rel);
        }
      }
    }
  }

  if (parsed && typeof parsed.clientModules === "object" && parsed.clientModules !== null) {
    for (const mod of Object.values(parsed.clientModules)) {
      if (!mod || typeof mod !== "object" || mod.async !== false || !Array.isArray(mod.chunks)) {
        continue;
      }
      const normalized = mod.chunks.map(normalizeChunkRel).filter(Boolean);
      // Exclude inherited root `/` sibling entry (`app/page-*.js`) when measuring non-root subroutes.
      if (
        appKey !== "/page" &&
        normalized.some((rel) => /^static\/chunks\/app\/page-[^/]+\.js$/.test(rel))
      ) {
        continue;
      }
      for (const rel of normalized) {
        if (!seen.has(rel)) {
          seen.add(rel);
          chunks.push(rel);
        }
      }
    }
  }
  return chunks.length > 0 ? chunks : null;
}

function discoverPageClientRefManifests(serverAppRoot) {
  const discovered = [];
  if (!fs.existsSync(serverAppRoot)) return discovered;
  function walk(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full);
      } else if (ent.name === "page_client-reference-manifest.js") {
        discovered.push(path.relative(serverAppRoot, full).replace(/\\/g, "/"));
      }
    }
  }
  walk(serverAppRoot);
  return discovered.sort();
}

function resolveRouteChunks(spec, nextDir, buildManifest, appBuildManifest) {
  const ordered = [];
  const seen = new Set();
  const pushAll = (items) => {
    if (!Array.isArray(items)) return;
    for (const item of items) {
      const rel = normalizeChunkRel(item);
      if (rel && !seen.has(rel)) {
        seen.add(rel);
        ordered.push(rel);
      }
    }
  };

  // 1. Prerendered App Router HTML reflects exact initial <script> tags delivered on first paint.
  if (spec.htmlFile) {
    const htmlPath = path.join(nextDir, "server", "app", spec.htmlFile);
    const htmlScripts = extractHtmlSyncScripts(htmlPath);
    if (htmlScripts) {
      pushAll(buildManifest.rootMainFiles);
      pushAll(htmlScripts);
      return { source: "prerendered-html+build-manifest", chunks: ordered };
    }
  }

  // 2. Classic / custom .next/app-build-manifest.json + .next/build-manifest.json.
  const appPages = appBuildManifest && typeof appBuildManifest.pages === "object" ? appBuildManifest.pages : null;
  if (appPages && Array.isArray(appPages[spec.appKey])) {
    pushAll(buildManifest.polyfillFiles);
    pushAll(buildManifest.rootMainFiles);
    pushAll(appPages[spec.appKey]);
    return { source: "app-build-manifest+build-manifest", chunks: ordered };
  }

  // 3. Next.js 16 dynamic SSR route resolution via page_client-reference-manifest.js + build-manifest.json.
  const crmPath = path.join(nextDir, "server", "app", spec.crmFile);
  const crmChunks = extractClientRefManifestChunks(crmPath, spec.appKey);
  if (crmChunks) {
    pushAll(buildManifest.polyfillFiles);
    pushAll(buildManifest.rootMainFiles);
    pushAll(crmChunks);
    return { source: "client-reference-manifest+build-manifest", chunks: ordered };
  }

  // 4. Pages-router fallback in build-manifest.json if present.
  const pagesMap = buildManifest && typeof buildManifest.pages === "object" ? buildManifest.pages : null;
  if (pagesMap && Array.isArray(pagesMap[spec.route])) {
    pushAll(buildManifest.polyfillFiles);
    pushAll(buildManifest.rootMainFiles);
    pushAll(pagesMap[spec.route]);
    return { source: "build-manifest-pages", chunks: ordered };
  }

  throw new Error(`Unable to resolve initial JS chunks for route "${spec.route}" in ${nextDir}`);
}

const { nextDir, reportOnly, selfTest } = parseArgs(process.argv.slice(2));
if (selfTest) {
  runSelfTest();
  process.exit(0);
}
const buildManifestPath = path.join(nextDir, "build-manifest.json");
if (!fs.existsSync(buildManifestPath)) {
  console.error(
    JSON.stringify(
      {
        status: "error",
        code: "missing_build_manifest",
        message: "Next.js build-manifest.json is unavailable; run npm run build first.",
      },
      null,
      2,
    ),
  );
  process.exit(1);
}

const buildManifest = readJsonIfExists(buildManifestPath);
const appBuildManifest =
  readJsonIfExists(path.join(nextDir, "app-build-manifest.json")) ??
  readJsonIfExists(path.join(nextDir, "server", "app-build-manifest.json"));

const sizeCache = new Map();
function measureChunk(relPath) {
  const cached = sizeCache.get(relPath);
  if (cached) return cached;
  const fullPath = path.join(nextDir, relPath);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Referenced JS chunk missing on disk: ${relPath}`);
  }
  const buf = fs.readFileSync(fullPath);
  const gz = zlib.gzipSync(buf, { level: 9 });
  const metrics = {
    chunk: relPath,
    rawBytes: buf.byteLength,
    gzipBytes: gz.byteLength,
  };
  sizeCache.set(relPath, metrics);
  return metrics;
}

const routeReports = [];
const violations = [];

for (const spec of ROUTE_SPECS) {
  const { source, chunks } = resolveRouteChunks(spec, nextDir, buildManifest, appBuildManifest);
  const measured = chunks.map(measureChunk);
  const rawBytes = measured.reduce((acc, item) => acc + item.rawBytes, 0);
  const gzipBytes = measured.reduce((acc, item) => acc + item.gzipBytes, 0);
  const rawKb = Number((rawBytes / 1024).toFixed(1));
  const gzipKb = Number((gzipBytes / 1024).toFixed(1));
  const deltaKb = spec.baselineRawKb !== null ? Number((rawKb - spec.baselineRawKb).toFixed(1)) : null;
  const deltaVsWave18Kb = spec.wave18BaselineRawKb !== null ? Number((rawKb - spec.wave18BaselineRawKb).toFixed(1)) : null;
  const deltaVsWave19Kb = spec.wave19BaselineRawKb !== null ? Number((rawKb - spec.wave19BaselineRawKb).toFixed(1)) : null;
  const deltaVsWave20Kb = spec.wave20BaselineRawKb !== null ? Number((rawKb - spec.wave20BaselineRawKb).toFixed(1)) : null;
  const deltaVsWave21Kb = spec.wave21BaselineRawKb !== null ? Number((rawKb - spec.wave21BaselineRawKb).toFixed(1)) : null;
  const deltaVsWave22Kb = spec.wave22BaselineRawKb !== null ? Number((rawKb - spec.wave22BaselineRawKb).toFixed(1)) : null;
  const deltaVsWave23Kb = spec.wave23BaselineRawKb !== null ? Number((rawKb - spec.wave23BaselineRawKb).toFixed(1)) : null;
  const deltaVsWave24Kb = spec.wave24BaselineRawKb !== null ? Number((rawKb - spec.wave24BaselineRawKb).toFixed(1)) : null;
  const deltaVsWave25Kb = spec.wave25BaselineRawKb !== null ? Number((rawKb - spec.wave25BaselineRawKb).toFixed(1)) : null;
  const deltaVsWave26Kb = spec.wave26BaselineRawKb !== null ? Number((rawKb - spec.wave26BaselineRawKb).toFixed(1)) : null;
  const deltaVsWave27Kb = spec.wave27BaselineRawKb !== null ? Number((rawKb - spec.wave27BaselineRawKb).toFixed(1)) : null;
  const deltaVsWave28Kb = spec.wave28BaselineRawKb !== null ? Number((rawKb - spec.wave28BaselineRawKb).toFixed(1)) : null;
  const deltaVsWave29Kb = spec.wave29BaselineRawKb !== null ? Number((rawKb - spec.wave29BaselineRawKb).toFixed(1)) : null;
  const deltaVsWave30Kb = spec.wave30BaselineRawKb !== null ? Number((rawKb - spec.wave30BaselineRawKb).toFixed(1)) : null;
  const deltaVsWave31Kb = spec.wave31BaselineRawKb !== null ? Number((rawKb - spec.wave31BaselineRawKb).toFixed(1)) : null;
  const deltaVsWave32Kb = spec.wave32BaselineRawKb !== null ? Number((rawKb - spec.wave32BaselineRawKb).toFixed(1)) : null;
  const deltaVsWave33Kb = spec.wave33BaselineRawKb !== null ? Number((rawKb - spec.wave33BaselineRawKb).toFixed(1)) : null;
  const deltaVsWave34Kb = spec.wave34BaselineRawKb !== null ? Number((rawKb - spec.wave34BaselineRawKb).toFixed(1)) : null;
  const deltaVsWave35Kb = spec.wave35BaselineRawKb !== null ? Number((rawKb - spec.wave35BaselineRawKb).toFixed(1)) : null;
  const deltaVsWave36Kb = spec.wave36BaselineRawKb !== null ? Number((rawKb - spec.wave36BaselineRawKb).toFixed(1)) : null;
  const deltaVsWave37Kb = spec.wave37BaselineRawKb !== null ? Number((rawKb - spec.wave37BaselineRawKb).toFixed(1)) : null;
  const deltaVsWave38Kb = spec.wave38BaselineRawKb !== null ? Number((rawKb - spec.wave38BaselineRawKb).toFixed(1)) : null;
  const deltaVsWave39Kb = spec.wave39BaselineRawKb !== null ? Number((rawKb - spec.wave39BaselineRawKb).toFixed(1)) : null;
  const deltaVsWave40Kb = spec.wave40BaselineRawKb !== null ? Number((rawKb - spec.wave40BaselineRawKb).toFixed(1)) : null;
  const deltaVsWave41Kb = spec.wave41BaselineRawKb !== null ? Number((rawKb - spec.wave41BaselineRawKb).toFixed(1)) : null;
  const deltaVsWave42Kb = spec.wave42BaselineRawKb !== null ? Number((rawKb - spec.wave42BaselineRawKb).toFixed(1)) : null;
  const deltaVsWave43Kb = spec.wave43BaselineRawKb !== null ? Number((rawKb - spec.wave43BaselineRawKb).toFixed(1)) : null;
  const deltaVsWave44Kb = spec.wave44BaselineRawKb !== null ? Number((rawKb - spec.wave44BaselineRawKb).toFixed(1)) : null;
  const deltaVsWave45Kb = spec.wave45BaselineRawKb !== null ? Number((rawKb - spec.wave45BaselineRawKb).toFixed(1)) : null;
  const deltaVsWave48Kb = spec.wave48BaselineRawKb !== null ? Number((rawKb - spec.wave48BaselineRawKb).toFixed(1)) : null;
  const reductionPct =
    spec.baselineRawKb !== null ? Number((((spec.baselineRawKb - rawKb) / spec.baselineRawKb) * 100).toFixed(2)) : null;
  const withinBudget = rawKb < spec.budgetRawKb;

  const topChunks = [...measured]
    .sort((a, b) => b.rawBytes - a.rawBytes)
    .slice(0, 3)
    .map((c) => ({
      chunk: c.chunk,
      rawKb: Number((c.rawBytes / 1024).toFixed(1)),
      gzipKb: Number((c.gzipBytes / 1024).toFixed(1)),
    }));

  const entry = {
    route: spec.route,
    manifestSource: source,
    chunkCount: chunks.length,
    rawBytes,
    rawKb,
    gzipBytes,
    gzipKb,
    wave17BaselineRawKb: spec.baselineRawKb,
    wave18BaselineRawKb: spec.wave18BaselineRawKb,
    wave19BaselineRawKb: spec.wave19BaselineRawKb,
    wave20BaselineRawKb: spec.wave20BaselineRawKb,
    wave21BaselineRawKb: spec.wave21BaselineRawKb,
    wave22BaselineRawKb: spec.wave22BaselineRawKb,
    wave23BaselineRawKb: spec.wave23BaselineRawKb,
    wave24BaselineRawKb: spec.wave24BaselineRawKb,
    wave25BaselineRawKb: spec.wave25BaselineRawKb,
    wave26BaselineRawKb: spec.wave26BaselineRawKb,
    wave27BaselineRawKb: spec.wave27BaselineRawKb,
    wave28BaselineRawKb: spec.wave28BaselineRawKb,
    wave29BaselineRawKb: spec.wave29BaselineRawKb,
    wave30BaselineRawKb: spec.wave30BaselineRawKb,
    wave31BaselineRawKb: spec.wave31BaselineRawKb,
    wave32BaselineRawKb: spec.wave32BaselineRawKb,
    wave33BaselineRawKb: spec.wave33BaselineRawKb,
    wave34BaselineRawKb: spec.wave34BaselineRawKb,
    wave35BaselineRawKb: spec.wave35BaselineRawKb,
    wave36BaselineRawKb: spec.wave36BaselineRawKb,
    wave37BaselineRawKb: spec.wave37BaselineRawKb,
    wave38BaselineRawKb: spec.wave38BaselineRawKb,
    wave39BaselineRawKb: spec.wave39BaselineRawKb,
    wave40BaselineRawKb: spec.wave40BaselineRawKb,
    wave41BaselineRawKb: spec.wave41BaselineRawKb,
    wave42BaselineRawKb: spec.wave42BaselineRawKb,
    wave43BaselineRawKb: spec.wave43BaselineRawKb,
    wave44BaselineRawKb: spec.wave44BaselineRawKb,
    wave45BaselineRawKb: spec.wave45BaselineRawKb,
    wave48BaselineRawKb: spec.wave48BaselineRawKb,
    deltaKb,
    deltaVsWave18Kb,
    deltaVsWave19Kb,
    deltaVsWave20Kb,
    deltaVsWave21Kb,
    deltaVsWave22Kb,
    deltaVsWave23Kb,
    deltaVsWave24Kb,
    deltaVsWave25Kb,
    deltaVsWave26Kb,
    deltaVsWave27Kb,
    deltaVsWave28Kb,
    deltaVsWave29Kb,
    deltaVsWave30Kb,
    deltaVsWave31Kb,
    deltaVsWave32Kb,
    deltaVsWave33Kb,
    deltaVsWave34Kb,
    deltaVsWave35Kb,
    deltaVsWave36Kb,
    deltaVsWave37Kb,
    deltaVsWave38Kb,
    deltaVsWave39Kb,
    deltaVsWave40Kb,
    deltaVsWave41Kb,
    deltaVsWave42Kb,
    deltaVsWave43Kb,
    deltaVsWave44Kb,
    deltaVsWave45Kb,
    deltaVsWave48Kb,
    reductionPct,
    budgetRawKb: spec.budgetRawKb,
    withinBudget,
    topChunks,
  };
  routeReports.push(entry);

  if (!withinBudget) {
    violations.push({
      route: spec.route,
      rawKb,
      budgetRawKb: spec.budgetRawKb,
      excessKb: Number((rawKb - spec.budgetRawKb).toFixed(1)),
    });
  }
}

const serverAppRoot = path.join(nextDir, "server", "app");
const configuredCrmSet = new Set(ROUTE_SPECS.map((s) => s.crmFile));
const discoveredPageCrms = discoverPageClientRefManifests(serverAppRoot);
const discoveredCrmSet = new Set(discoveredPageCrms);
const untrackedPageCrms = discoveredPageCrms.filter((rel) => !configuredCrmSet.has(rel));
const missingPageCrms = [...configuredCrmSet].filter((rel) => !discoveredCrmSet.has(rel)).sort();
const crmCoverageComplete = untrackedPageCrms.length === 0 && missingPageCrms.length === 0;

if (!crmCoverageComplete) {
  violations.push({
    route: "__crm_coverage_invariant__",
    untrackedPageCrms,
    missingPageCrms,
  });
}

const wave17Benchmarked = routeReports.filter((r) => typeof r.reductionPct === "number");
const avgReductionPct = Number(
  (wave17Benchmarked.reduce((acc, r) => acc + r.reductionPct, 0) / wave17Benchmarked.length).toFixed(2),
);

const summary = {
  status: violations.length === 0 ? "pass" : "fail",
  enforced: !reportOnly,
  routeCount: routeReports.length,
  allSeventeenRoutesSub825Kb: routeReports.every((r) => r.rawKb < 825.0),
  allSeventeenRoutesSub844Kb: routeReports.every((r) => r.rawKb < 844.0),
  allSeventeenRoutesSub860Kb: routeReports.every((r) => r.rawKb < 860.0),
  allSeventeenRoutesSub900Kb: routeReports.every((r) => r.rawKb < 900.0),
  allSeventeenRoutesSub946Kb: routeReports.every((r) => r.rawKb < 946.0),
  allSeventeenRoutesSub960Kb: routeReports.every((r) => r.rawKb < 960.0),
  allSeventeenRoutesSub975Kb: routeReports.every((r) => r.rawKb < 975.0),
  allSeventeenRoutesSub1000Kb: routeReports.every((r) => r.rawKb < 1000.0),
  allSeventeenRoutesSub1024Kb: routeReports.every((r) => r.rawKb < 1024.0),
  agentSub825Kb: routeReports.every((r) => r.route !== "/agent" || r.rawKb < 825.0),
  agentSub844Kb: routeReports.every((r) => r.route !== "/agent" || r.rawKb < 844.0),
  agentSub860Kb: routeReports.every((r) => r.route !== "/agent" || r.rawKb < 860.0),
  agentSub900Kb: routeReports.every((r) => r.route !== "/agent" || r.rawKb < 900.0),
  agentSub946Kb: routeReports.every((r) => r.route !== "/agent" || r.rawKb < 946.0),
  agentSub960Kb: routeReports.every((r) => r.route !== "/agent" || r.rawKb < 960.0),
  agentSub975Kb: routeReports.every((r) => r.route !== "/agent" || r.rawKb < 975.0),
  agentSub1000Kb: routeReports.every((r) => r.route !== "/agent" || r.rawKb < 1000.0),
  agentSub1024Kb: routeReports.every((r) => r.route !== "/agent" || r.rawKb < 1024.0),
  agentSub1100Kb: routeReports.every((r) => r.route !== "/agent" || r.rawKb < 1100.0),
  agentSub1200Kb: routeReports.every((r) => r.route !== "/agent" || r.rawKb < 1200.0),
  agentSub1300Kb: routeReports.every((r) => r.route !== "/agent" || r.rawKb < 1300.0),
  agentSub1385Kb: routeReports.every((r) => r.route !== "/agent" || r.rawKb < 1385.0),
  agentSub1400Kb: routeReports.every((r) => r.route !== "/agent" || r.rawKb < 1400.0),
  agentSub1500Kb: routeReports.every((r) => r.route !== "/agent" || r.rawKb < 1500.0),
  agentSub1600Kb: routeReports.every((r) => r.route !== "/agent" || r.rawKb < 1600.0),
  preflightSub620Kb: routeReports.every((r) => r.route !== "/preflight" || r.rawKb < 620.0),
  preflightSub635Kb: routeReports.every((r) => r.route !== "/preflight" || r.rawKb < 635.0),
  preflightSub645Kb: routeReports.every((r) => r.route !== "/preflight" || r.rawKb < 645.0),
  homeSub645Kb: routeReports.every((r) => r.route !== "/" || r.rawKb < 645.0),
  homeSub658Kb: routeReports.every((r) => r.route !== "/" || r.rawKb < 658.0),
  homeSub662Kb: routeReports.every((r) => r.route !== "/" || r.rawKb < 662.0),
  homeSub700Kb: routeReports.every((r) => r.route !== "/" || r.rawKb < 700.0),
  agentWorkspaceSub620Kb: routeReports.every((r) => r.route !== "/agent/workspace" || r.rawKb < 620.0),
  agentWorkspaceSub630Kb: routeReports.every((r) => r.route !== "/agent/workspace" || r.rawKb < 630.0),
  agentWorkspaceSub640Kb: routeReports.every((r) => r.route !== "/agent/workspace" || r.rawKb < 640.0),
  agentWorkspaceSub710Kb: routeReports.every((r) => r.route !== "/agent/workspace" || r.rawKb < 710.0),
  workspaceSub670Kb: routeReports.every((r) => r.route !== "/workspace" || r.rawKb < 670.0),
  workspaceSub682Kb: routeReports.every((r) => r.route !== "/workspace" || r.rawKb < 682.0),
  workspaceSub684Kb: routeReports.every((r) => r.route !== "/workspace" || r.rawKb < 684.0),
  workspaceSub688Kb: routeReports.every((r) => r.route !== "/workspace" || r.rawKb < 688.0),
  workspaceSub695Kb: routeReports.every((r) => r.route !== "/workspace" || r.rawKb < 695.0),
  workspaceSub752Kb: routeReports.every((r) => r.route !== "/workspace" || r.rawKb < 752.0),
  workspaceSub782Kb: routeReports.every((r) => r.route !== "/workspace" || r.rawKb < 782.0),
  workspaceSub792Kb: routeReports.every((r) => r.route !== "/workspace" || r.rawKb < 792.0),
  workspaceSub800Kb: routeReports.every((r) => r.route !== "/workspace" || r.rawKb < 800.0),
  workspaceSub818Kb: routeReports.every((r) => r.route !== "/workspace" || r.rawKb < 818.0),
  sixteenOfSeventeenSub660Kb: routeReports.filter((r) => r.rawKb < 660.0).length >= 16,
  sixteenOfSeventeenSub670Kb: routeReports.filter((r) => r.rawKb < 670.0).length >= 16,
  sixteenOfSeventeenSub682Kb: routeReports.filter((r) => r.rawKb < 682.0).length >= 16,
  sixteenOfSeventeenSub684Kb: routeReports.filter((r) => r.rawKb < 684.0).length >= 16,
  sixteenOfSeventeenSub700Kb: routeReports.filter((r) => r.rawKb < 700.0).length >= 16,
  sixteenOfSeventeenSub735Kb: routeReports.filter((r) => r.rawKb < 735.0).length >= 16,
  sixteenOfSeventeenSub800Kb: routeReports.filter((r) => r.rawKb < 800.0).length >= 16,
  sixteenOfSeventeenSub900Kb: routeReports.filter((r) => r.rawKb < 900.0).length >= 16,
  sixteenOfSeventeenSub1Mb: routeReports.filter((r) => r.rawKb < 1000.0).length >= 16,
  crmCoverage: {
    complete: crmCoverageComplete,
    expectedCount: configuredCrmSet.size,
    discoveredCount: discoveredPageCrms.length,
    untrackedPageCrms,
    missingPageCrms,
  },
  wave17BenchmarkedRouteCount: wave17Benchmarked.length,
  uniqueChunksMeasured: sizeCache.size,
  averageReductionVsWave17Pct: avgReductionPct,
  routes: routeReports,
  violations,
};

console.log(JSON.stringify(summary, null, 2));

if (!reportOnly && violations.length > 0) {
  process.exit(1);
}
