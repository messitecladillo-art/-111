import type { CloudMask } from './topic-lab/cloud-appearance-schema.ts';

// Coordinates are in a 100 × 100 design space. Solid regions and cut-outs define both the
// packing mask and its visible silhouette; separate handles, wheels and pillars remain legible.
type Point = [number, number];
type Part = { polygon: Point[]; cut?: boolean };
const polygon = (...points: Point[]): Part => ({ polygon: points });
function ellipse(x: number, y: number, rx: number, ry: number): Part {
  return { polygon: Array.from({ length: 64 }, (_, i) => {
    const t = 2 * Math.PI * i / 64;
    return [x + rx * Math.cos(t), y + ry * Math.sin(t)];
  }) };
}
const oval = (x: number, y: number, rx: number, ry: number): Part => ({ ...ellipse(x,y,rx,ry), cut: true });
const rect = (x: number, y: number, r: number, b: number): Part => polygon([x,y], [r,y], [r,b], [x,b]);
const cutRect = (x: number, y: number, r: number, b: number): Part => ({ ...rect(x,y,r,b), cut: true });
const designs = [
  { code: 19, name: 'hotpot', label: '鸳鸯火锅', match: /火锅|鸳鸯锅|九宫格锅|串串香/u, aspect: 1.84,
    parts: [
      ellipse(9,42,8,12), oval(9,42,4.5,7), ellipse(91,42,8,12), oval(91,42,4.5,7),
      polygon([10,39],[90,39],[86,67],[79,83],[68,91],[32,91],[21,83],[14,67]), ellipse(50,38,40,27),
      {...polygon([12,46],[23,54],[39,60],[56,61],[75,55],[88,46],[84,52],[73,59],[57,65],[38,64],[22,58]), cut:true},
      {...polygon([44,11],[46,12],[58,21],[60,27],[59,33],[53,39],[44,44],[42,49],[45,55],[51,59],[48,60],[41,56],[38,50],[39,44],[47,38],[54,34],[57,28],[55,23]),cut:true},
      polygon([33,92],[67,92],[71,96],[29,96]),
    ] },
  { code: 20, name: 'drone', label: '四旋翼无人机', match: /无人机|四旋翼|植保机|航拍器/u, aspect: 1.76,
    parts: [
      ...[[18,21],[82,21],[18,79],[82,79]].flatMap(([x,y]) => [ellipse(x,y,17,16),oval(x,y,11,10)]),
      polygon([15,24],[19,17],[44,38],[56,38],[81,17],[85,24],[64,47],[64,53],[85,76],[81,83],[56,62],[44,62],[19,83],[15,76],[36,53],[36,47]),
      ellipse(50,50,14,23),
    ] },
  { code: 21, name: 'paw', label: '宠物爪印', match: /宠物|伴侣动物|猫咪|犬只/u, aspect: 1.22,
    parts: [ellipse(14,46,10,16),ellipse(36,25,11,19),ellipse(64,25,11,19),ellipse(86,46,10,16),
      polygon([18,78],[22,67],[33,55],[42,43],[49,40],[56,42],[66,52],[79,69],[83,80],[81,89],[74,94],[65,94],[51,90],[36,94],[27,94],[19,88])] },
  { code: 11, name: 'care_bowl', label: '带盖餐盘', match: /助餐|食堂|就餐|送餐|晚餐|供餐|餐盘|配餐|饭盒|餐饮/u, aspect: 1.98,
    parts: [ellipse(50,12,5,6), rect(48,15,52,22),
      polygon(...Array.from({length:65},(_,i): Point => [50-43*Math.cos(i*Math.PI/64),70-52*Math.sin(i*Math.PI/64)]),[93,73],[7,73]),
      polygon([1,77],[99,77],[98,81],[88,88],[67,91],[33,91],[12,88],[2,81]), polygon([38,93],[62,93],[67,97],[33,97])] },
  { code: 12, name: 'transit_bus', label: '接驳巴士', match: /公交|巴士|接驳|校车|通勤车|公共交通|班车|客运/u, aspect: 2.05,
    parts: [polygon([3,24],[5,17],[13,13],[77,13],[85,17],[92,29],[98,57],[98,77],[94,82],[4,82],[1,74],[1,32]),
      ellipse(21,82,9,15),ellipse(78,82,9,15),oval(21,83,3.5,6),oval(78,83,3.5,6),
      cutRect(8,22,22,39),cutRect(26,22,40,39),cutRect(44,22,58,39),cutRect(62,22,75,39),
      { ...polygon([79,23],[83,25],[89,40],[79,40]), cut:true }] },
  { code: 13, name: 'museum_arch', label: '展馆门廊', match: /博物馆|文博|美术馆|展馆|文旅|古建|古镇|非遗|景区/u, aspect: 1.66,
    parts: [polygon([1,32],[13,28],[48,6],[52,6],[87,28],[99,32],[95,39],[5,39]),
      rect(9,41,91,85), oval(29,70,6,10), cutRect(23,70,35,86),
      oval(50,67,7,10), cutRect(43,67,57,86), oval(71,70,6,10), cutRect(65,70,77,86),
      rect(7,85,93,90),rect(3,92,97,98)] },
  { code: 14, name: 'smart_watch', label: '监测腕表', match: /手表|手环|腕表|智能穿戴|健康监测/u, aspect: .92,
    parts:[polygon([34,2],[66,2],[71,23],[29,23]),polygon([29,77],[71,77],[66,98],[34,98]),
      polygon([24,25],[74,25],[84,31],[86,63],[80,75],[19,75],[14,68],[14,34]),rect(88,41,93,55)] },
  { code: 15, name: 'teacup_leaf', label:'茶杯', match:/茶饮|咖啡|奶茶|茶馆|茶杯/u, aspect:1.45,
    parts:[ellipse(76,46,21,24),oval(78,45,12,14),polygon([7,22],[74,22],[72,58],[65,74],[54,83],[27,83],[16,72],[9,53]),
      polygon([3,87],[87,87],[80,93],[14,93])] },
  { code: 16, name: 'book_scroll', label:'展开的书本', match:/图书馆|阅读|教材|书店|教辅|电子书|读书/u, aspect:1.6,
    parts:[polygon([2,18],[16,12],[33,12],[47,20],[49,86],[34,78],[17,78],[2,83]),
      polygon([51,20],[67,12],[84,12],[98,18],[98,83],[84,78],[67,78],[51,86])] },
  { code: 17, name: 'delivery_box', label: '快递包裹', match: /即时零售|闪电仓|前置仓|快递|物流配送|同城急送/u, aspect: 1.35,
    parts: [polygon([4,23],[58,3],[95,23],[95,78],[45,98],[4,75]),
      {...polygon([4,22],[46,39],[95,21],[95,25],[47,43],[46,97],[44,96],[44,43],[4,26]), cut:true},
      {...polygon([24,15],[68,33],[74,31],[29,13]), cut:true}] },
  { code: 18, name: 'charge_point', label: '充电桩', match: /充电桩|充电站|共享充电/u, aspect: 1.04,
    parts: [polygon([11,8],[17,4],[64,4],[69,10],[69,87],[10,87]), cutRect(20,13,59,27),
      rect(4,90,75,96), polygon([68,26],[77,31],[80,40],[80,68],[84,73],[88,70],[88,44],[85,40],[85,32],[90,29],[94,34],[94,72],[90,78],[81,79],[75,72],[75,43],[73,37],[68,34])] },
];
export type ReportCloudObject = typeof designs[number];
export function reportCloudObject(topic: string, terms: readonly string[], code?: number): ReportCloudObject | undefined {
  const saved = designs.find(design => design.code === code);
  if (saved) return saved;
  const named = designs.find(design => design.match.test(topic));
  if (named) return named;
  let best: ReportCloudObject | undefined;
  let highest = 0;
  for (const design of designs) {
    const matches = terms.filter(term => design.match.test(term)).length;
    if (matches > highest) {
      best = design;
      highest = matches;
    }
  }
  return best;
}

const cached = new Map<number, CloudMask>();

/** Compact occupancy grid for the packer. PNG rendering samples the same polygons at print resolution. */
export function reportObjectMask(design: ReportCloudObject, resolution: 128 | 960 = 128): CloudMask {
  const key = design.code * 10000 + resolution;
  const saved = cached.get(key);
  if (saved) return saved;
  const height = Math.min(resolution, Math.round(resolution / design.aspect));
  const width = Math.min(resolution, Math.round(height * design.aspect));
  const rows = Array.from({ length: height }, () => new Uint8Array(width));
  for (const { polygon: points, cut } of design.parts) {
    for (let y = 0; y < height; y++) {
      const scanline = (y + .5) * 100 / height;
      const intersections: number[] = [];
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [x1, y1] = points[j];
        const [x2, y2] = points[i];
        if ((y1 > scanline) !== (y2 > scanline)) {
          intersections.push(x1 + (scanline - y1) * (x2 - x1) / (y2 - y1));
        }
      }
      intersections.sort((a, b) => a - b);
      for (let i = 0; i + 1 < intersections.length; i += 2) {
        const left = Math.ceil(intersections[i] * width / 100 - .5);
        const right = Math.ceil(intersections[i + 1] * width / 100 - .5);
        rows[y].fill(cut ? 0 : 1, Math.max(0, left), Math.min(width, right));
      }
    }
  }
  const mask = { width, height, bits: rows.map(row => row.join('')).join(''), label: design.label };
  cached.set(key, mask);
  return mask;
}

/** Draw the original vector boundaries. The occupancy grid is exclusively for collision detection. */
export function reportObjectPaths(design: ReportCloudObject, fill: string): string {
  return design.parts.map(({ polygon: points, cut }) => {
    const d = points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(3)} ${y.toFixed(3)}`).join('') + 'Z';
    return `<path d="${d}" fill="${cut ? '#FFFFFF' : fill}"/>`;
  }).join('');
}
