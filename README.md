# 远星邮航

```sh
npm ci
npm run dev
```

```sh
docker compose up --build
```

Docker 地址为 http://localhost:8046 。

## 翡翠站翼面污染约束

翡翠站（JADE）的左右太阳翼各分 4 个可结算翼段（共 8 段）。每次点火的喷流沿
推力反向呈锥状扩散，命中的翼段与沉积量取决于喷流扫过翼阵时刻的站翼朝向；
污量按翼段跨点火累计，任一翼段超过上限（100）即由翡翠站拒收。

- `src/features/contamination/model/wing.ts`：翼段几何、站翼朝向随星系时钟的模型。
- `src/features/contamination/lib/plume.ts`：喷流锥–翼段求交、逐股沉积、累计/末次核验、回放时刻污量。
- `src/features/contamination/lib/arrangements.ts`：同一交付「翡翠医疗补给（曙光港 → 翡翠站）」的
  四种点火安排（标准窗口陷阱路线、错时转窗、偏航修正、晚窗快接），均可改变方向与时机。
- `src/features/maneuvers/model/voyage.ts`：污染结算接入航程模拟；累计超限且货件齐备时
  航程结果为 `contaminated`（污染拒收，无运费），并生成喷流扫掠事件与结算尾帧。
- `src/features/orbits/ui/OrbitCanvas.tsx`：星图上绘制翡翠站分段太阳翼、喷流锥、
  随时间累积的翼段污量与红色超限翼段标注。
- `src/features/contamination/ui/ContaminationPanel.tsx`：四种安排的耗油/抵站/末次核验/
  累计结算对比与翼段沉积台账；`ContamSettlement` 在航程回放中给出实际结算。

### 快速复现陷阱路线

1. 接单「翡翠医疗补给」并装载「冷链医药」（默认机动即标准窗口安排）。
2. 打开左侧「翼面污染约束」面板：标准窗口的**末次点火核验通过（峰值 38.0 ≤ 100）**，
   但 L3 翼段「转移 68.7 + 制动 38.0 = 106.7」累计超限。
3. 点击卡片上的「回放陷阱路线」可一键载入 FL-901 演练回放：星图终帧高亮
   `L3 超限 107`，回放面板给出实际污染拒收结算与逐股沉积。
4. 改用「错时转窗 / 偏航修正 / 晚窗快接」任一安排，累计峰值降到约 48–50，
   可正常交会卸货（奖励 540 CR）。
