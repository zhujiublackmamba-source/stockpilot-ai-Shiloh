/* Hashmark front end. No framework: state -> render functions -> innerHTML, with event delegation. */
(() => {
  'use strict';
  const H = window.HASHMARK;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const app = $('#app');
  if (!H) { app.innerHTML = '<p style="padding:40px 0">Data file missing. Run <code>python hashmark/pipeline/build.py</code>.</p>'; return; }

  const store = {
    get(k, d) { try { const v = localStorage.getItem('hm.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('hm.' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
  };
  const PAGES = ['board', 'weekly', 'calls', 'bold', 'matchups', 'defenses', 'lineup', 'model'];
  const POS = ['QB', 'RB', 'WR', 'TE', 'K', 'DST'];
  const S = {
    lang: store.get('lang', 'zh'), fmt: store.get('fmt', 'ppr'), page: 'board',
    pos: 'ALL', q: '', game: null, sort: 'proj', limit: 60, sel: null, wx: {}, tx: {},
    roster: store.get('roster', null), slots: store.get('slots', { QB: 1, RB: 2, WR: 2, TE: 1, FLEX: 1, K: 1, DST: 1 }),
    mode: 'mean', h2h: store.get('h2h', null), mu: null, defSort: { k: 'adj_ypt', d: -1 },
    accSeason: null, calPos: 'WR', trackWeek: null, callWeek: null, trackQ: '', lab: 'ypt', flPos: 'RB', flMode: 'r',
    wk: null, wkPos: 'ALL', wkSort: 'proj', wkQ: '', wkLim: 40, wkHit: store.get('wkHit', 3),
  };

  /* ------------------------------------------------------------------ i18n */
  const L = {
    zh: {
      board: '本周榜单', matchups: '对阵室', defenses: '防守画像', lineup: '阵容优化', model: '模型与回测',
      week: '第 {0} 周', boardT: '第 {0} 周 <mark>预测榜</mark>',
      boardP: '每个数字都来自同一条流水线:盘口隐含得分 → 球队进攻量与效率 → 球员机会份额 → 每次机会的期望值 → 对位修正 → 与球队总量对账 → {0} 次整场比赛模拟。点任意球员看这个数字是怎么来的。',
      kMae: '回测平均误差', kNaive: '朴素基线 {0}', kPlayers: '本周球员', kSims: '每场模拟次数', kData: '数据截至',
      wkN: '第 {0} 周', search: '搜索球员 / 球队', pos: '位置', all: '全部', sortBy: '排序',
      sProj: '预测分', sFloor: '下限', sCeil: '上限', sEnv: '环境加成', sVal: '相对赛季均值',
      player: '球员', proj: '预测', range: '下限 – 上限(码线标尺)', floor: '下限', ceil: '上限', implied: '球队隐含分',
      env: '环境', vsPos: '对手克位', line: '预测数据线', more: '再显示 {0} 人', none: '没有符合条件的球员',
      lgBand: '10%–90% 区间', lgCore: '25%–75% 区间', lgMed: '中位数', lgMean: '预测均值',
      envTip: '如果盘口、对手防守、对位、天气都处于中性水平,这名球员的预测会差多少分。',
      vsTip: '{0} 防守对 {1}:对手球员相对自己近期常态 {2} 分/场(样本 {3} 人次),按放分从多到少排联盟第 {4}。',
      consT: '共识数据', consB: '{0}:本周外部共识的投影明显出错(全队每次接球 {1} 码、每次冲球 {2} 码;存档里任何一队都没超过 14.5 和 6.0),已停用:这支队的“共识”一栏和公布数字的锚点本周改用 ESPN 的投影(ESPN 只给 PPR;半 PPR 和标准计分按我们预计的接球数换算)。',
      stale: '伤病报告', staleB: '最新公开的伤病报告是第 {0} 周。第 {1} 周的正式名单周三至周五陆续公布;带 “?” 的状态沿用上周,出场概率已按历史回归打折。重新运行数据管线即可更新。',
      espnB: '伤病状态来自 ESPN 伤病列表(更新于 {0} UTC),并与共识源交叉核对:一方标记缺阵、另一方仍给出完整预测时,按"出战成疑"处理。这是周中状态,周五官方报告公布后还会变化;重新运行数据管线即可更新。',
      q: '出战成疑', d: '大概率缺阵', o: '缺阵', pPlay: '出场概率 {0}%',
      close: '关闭', projected: '预测得分', dist: '得分分布', distS: '{0} 次模拟中的 {1} 次抽样', dnp: '不出场 {0}%',
      p10: '下限 10%', p25: '25%', p50: '中位数', p75: '75%', p90: '上限 90%',
      statline: '预测数据线', why: '这个数字从哪来', whyS: '把该因素调回中性后,预测会改变多少分',
      fMarket: '盘口环境', fDefense: '对手防守', fTilt: '对位倾斜', fWeather: '天气', fAbs: '队友缺阵',
      matchup: '对位拆解', matchupS: '防守方相对预期多放/少放的码数 × 该球员的使用分布',
      usage: '角色与使用', recent: '最近比赛', addRoster: '加入我的阵容', inRoster: '已在阵容中', remove: '移出',
      tsh: '目标份额', csh: '冲球份额', snap: '上场比例', now: '本周预测', recentS: '近 3 场', longS: '长期', adot: '平均传球深度',
      rz: '红区机会/场', ez: '端区目标/场', gl: '5 码内冲球/场', skill: '效率(相对期望)',
      depthBL: '线后', depthSH: '短 1–9', depthMD: '中 10–19', depthDP: '深 20+', left: '左', middle: '中', right: '右',
      useShare: '他的使用 {0}%', defAllow: '防守 {0}', posGroup: '位置组', depthGroup: '传球深度', sideGroup: '场地方向',
      softer: '放得多', tougher: '守得紧', tiltW: '模型对该信号的采信权重:位置 {0} · 深度 {1} · 方向 {2}(由历史数据逐赛季学习得到,见模型页)',
      att: '传球', cmp: '完成', yds: '码', td: '达阵', int: '抄截', car: '冲球', tgt: '目标', rec: '接球', fum: '掉球',
      fgm: '射门命中', fga: '射门次数', xpm: '附加分', dist2: '平均距离', sk: '擒杀', fr: '夺回掉球', pa: '预计失分',
      opp: '对手', wk: '周', seasonAvg: '赛季场均 {0}({1} 场)',
      muT: '对阵 <mark>室</mark>', muP: '每场比赛的量、效率、战术倾向和天气。拖动天气滑块,全站预测会跟着重算。',
      spread: '让分', total: '大小分', kickoff: '开球', roof: '场馆', homeWin: '主队胜率',
      wxT: '天气', wxS: '风与低温只移动传/跑结构,不动总得分(盘口已含天气)', temp: '气温 °F', wind: '风速 mph', precip: '降水',
      dry: '无', wet: '有雨雪', reset: '恢复默认', live: '拉取实时预报', indoor: '室内场馆,天气不影响比赛',
      srcF: '实时预报', srcC: '历史同期气候均值({0} 场)', srcI: '室内', srcU: '手动设定', srcL: '实时预报(刚更新)',
      liveFail: '当前查看环境禁止外部请求;把网站部署到自己的域名后这个按钮即可使用,也可以直接拖滑块。',
      wxEff: '传球码/目标 {0} · 完成率 {1} · 传球占比 {2}',
      cmpPlays: '进攻回合', cmpPass: '传球占比', cmpDb: '传球回合', cmpRun: '设计冲球', cmpPy: '传球码', cmpRy: '冲球码',
      cmpYpt: '码/目标', cmpYpc: '码/冲球', cmpTd: '进攻达阵', cmpSack: '被擒杀率', cmpImp: '隐含得分', cmpSim: '模拟得分 10–90%',
      whenBall: '{0} 进攻 vs {1} 防守', topPlays: '本场主要球员', noNotes: '没有突出的战术错配,按基准预测。',
      nBlitzHi: '{0} 闪击率 {1}(联盟第 {2} 高)。', nBlitzLo: '{0} 很少闪击,闪击率 {1}(联盟第 {2} 高)。',
      nBlitzQb: '{0} 面对闪击时每次回撤 EPA 比平时 {1}。', nBlitzQbNA: '{0} 的闪击样本不足,模型不做调整。',
      nFunnelP: '对手面对 {0} 更愿意传球(传球倾向高于预期 {1},联盟第 {2}):传球漏斗。',
      nFunnelR: '对手面对 {0} 更愿意跑球(传球比例比预期低 {1}):跑球漏斗。',
      nBox8: '{0} 重兵堆箱(8 人以上 {1},联盟第 {2}),堆箱时场均放 {3} 码/冲球。',
      nBoxLt: '{0} 常用轻箱(6 人以下 {1},联盟第 {2}),轻箱时放 {3} 码/冲球。',
      nDeep: '{0} 被打深球的比例高({1} 的目标在 20 码以上,联盟第 {2});{3} 平均传球深度 {4} 码。',
      nPos: '对手进攻打 {0} 时,{1} 的目标份额比平时高 {2};该位置得分相对球员常态 {3} 分/场(放分排第 {4})。',
      nPosLo: '{0} 把 {1} 的目标份额压低 {2}。',
      nPress: '压力错配:{0} 防守施压比对手常态高 {1},而 {2} 进攻线被施压率 {3}(联盟第 {4} 高)。',
      nRunSoft: '{0} 的冲球防守偏软:经赛程校正每次冲球多放 {1},被 10+ 码冲球率第 {2}。',
      nRunTough: '{0} 的冲球防守很硬:每次冲球少放 {1},零码以下拦截率 {2}。',
      nPassSoft: '{0} 的传球防守偏软:经赛程校正每个目标多放 {1}。', nPassTough: '{0} 的传球防守很硬:每个目标少放 {1}。',
      nScriptF: '{0} 让 {1} 分:领先后更多跑球,预测传球占比 {2}。', nScriptD: '{0} 受让 {1} 分:落后追分,预测传球占比 {2}。',
      nWx: '天气:风 {0} mph、{1}°F{2}。传球码/目标 {3},传球占比 {4}。',
      nPA: '{0} 的 play-action 使用率 {1}(第 {2}),动态(motion)使用率 {3}。',
      defT: '防守 <mark>画像</mark>', defP: '32 支防守的习惯与弱点。倾向类指标是原始比率;“相对预期”类指标已扣除对手本身的强弱。点表头排序。',
      gTend: '战术倾向', gAdj: '相对对手常态(赛程校正)', gFun: '目标份额漏斗', gDvp: '位置失分(超出球员常态)',
      cBlitz: '闪击', cPress: '施压', cBox: '平均箱内', cBox8: '8+ 箱', cBoxL: '轻箱', cAdot: '被传深度', cDeep: '深传占比',
      cYpt: '码/目标', cYpc: '码/冲球', cTd: '达阵', cSack: '擒杀', cInt: '抄截', team: '球队',
      scLo: '放得少 / 守得紧', scHi: '放得多 / 守得松', scSeq: '低 → 高', rank: '联盟第 {0}',
      dvpNote: '诚实说明:位置失分(DvP)在模型之外没有残余预测力。回测中“某防守对某位置的历史超额失分”与下一场预测误差的相关系数约为 0(样本 1 万多球员场次),所以它只作为观察参考,模型不会额外加权。',
      luT: '阵容 <mark>优化</mark>', luP: '加入你的球员,按期望值、下限或上限排出首发;任意两人可以直接比较“谁得分更高”的概率。同一场比赛里的球员在模拟中是相关的。',
      myRoster: '我的阵容', example: '这是示例阵容,加入或移除任意球员后即保存为你自己的。', addPh: '输入名字加入球员…',
      slots: '首发位配置', mode: '优化目标', mMean: '期望值', mFloor: '稳健(下限)', mCeil: '搏上限',
      optimal: '最优首发', bench: '替补', totalP: '首发总分', expTot: '期望', empty: '空缺', clear: '清空阵容',
      h2h: '二选一', h2hS: '基于同一批模拟,不出场记 0 分', pick: '选择球员…', beats: '得分更高的概率', vs: '对',
      modelT: '模型与 <mark>回测</mark>',
      modelP: 'Hashmark 先用一个结构化的七层模型独立给出预测,再与行业共识对标融合。所有准确率数字都是滚动回测:预测任何一周时,只使用该周开球前已经发生的比赛。超参数只在 {0} 赛季上调过,{1} 赛季是没碰过的测试集。',
      layersT: '模型结构', accT: '独立模型 vs 朴素基线(滚动回测)', accS: '样本:预测 ≥ 5 分且实际出场的球员,第 2 周起',
      aPos: '位置', aN: '样本', aModel: '独立模型', aEwm: '近期加权均值', aSeason: '赛季均值', aLast4: '近 4 场', aGain: '较最佳基线', aR: '相关 r', aBias: '偏差',
      mae: '平均绝对误差', weeklyT: '{0} 赛季逐周误差', weeklyS: '平均绝对误差(PPR),越低越好', naive: '朴素基线',
      calT: '分布校准', calS: '实际得分落在模拟分布各十分位的比例;完美校准时每根柱子都是 10%',
      cov: '80% 区间覆盖率', below: '低于下限', above: '高于上限', target: '目标',
      ksT: '踢球手与防守组', labT: '天气实验室', labS: '{0}–{1} 赛季 {2} 场球队比赛;每场与该队当季自身均值比较',
      labY: '相对球队赛季均值的变化', lab_ypt: '传球码/次', lab_cr: '完成率', lab_db_share: '传球占比', lab_ypc: '码/冲球', lab_fg: '射门命中率', lab_mkt: '实际得分/盘口隐含',
      coefT: '估计系数', perMph: '每 mph(8 以上)', perDeg: '每 °F(40 以下)', wetGame: '雨雪比赛', used: '进入模型', notUsed: '不显著,置零',
      mktNote: '盘口残差一行说明:即使收盘盘口已经考虑了天气,大风比赛的实际得分仍略低于隐含得分。模型不重复调整总分,只调整传跑结构。',
      honestT: '数据不支持的,我没有硬加', honest1: '位置对位(DvP)在模型之外没有残余信号:相关系数约 0。所谓“这支防守特别怕外接手”大多是对手强弱和样本噪音。',
      honest2: '对位倾斜层的权重由数据学习:{0}。信号弱,所以它对预测的影响被限制在很小的范围内。',
      honest3: '把模型和朴素均值再做一次线性融合,样本外没有提升(误差反而略增),所以没有采用。',
      honest4: '单周 fantasy 得分的大部分波动不可预测。这里的平均误差约 {0} 分,最好的公开预测也在这个量级。请把上下限当作决策依据,而不是只看均值。',
      coefTeam: '球队层回归(标准化系数)', trackT: '历史预测 vs 实际', trackS: '{0} 赛季,赛前预测 ≥ 7 分的球员', actual: '实际', diff: '差值',
      srcT: '数据来源与新鲜度', src1: 'nflverse 开放数据:逐回合、球员周数据、上场快照、伤病报告、名单;FTN 战术标注(闪击、箱内人数、play-action、motion)。',
      src2: '盘口:nflverse 赛程表,未开赛的比赛用 ESPN 当前盘口覆盖。本周伤病:ESPN 伤病列表。天气:Open-Meteo 开球时段预报,取不到时用该球场同月历史均值。',
      src3: '{0}–{1} 赛季共 {2} 个进攻回合、{3} 个球员场次。生成时间 {4} UTC。',
      foot: 'Hashmark · 开放数据 + 自研模型 · 仅供娱乐与研究,不构成投注建议。',
      l1: '盘口锚定', l1p: '让分与大小分换算成每队隐含得分。这是公开信息里最强的先验,已经包含伤病、对手和天气预期。',
      l2: '球队量与效率', l2p: '12 个小回归把球队近况、首发四分卫本人历史、赛程校正后的对手防守和盘口,变成传球回合、冲球次数、码/目标、达阵数。',
      l3: '机会份额', l3p: '目标与冲球份额用快慢两个时钟加上场比例趋势预测;队友缺阵时按位置组重新分配;对手的位置漏斗作用在量上。',
      l4: '机会定价', l4p: '每个目标和每次冲球按传球深度、场地位置给出联盟期望码数与达阵率;球员长期超出期望的部分是经验贝叶斯收缩的技能项。',
      l5: '对位倾斜', l5p: '防守在各位置、各深度、各方向上相对预期多放的码数,与球员自己的使用分布做内积。权重由历史数据学习。',
      l6: '自上而下对账', l6p: '球员数据线按比例缩放,使其加总等于第二层的球队总量:形状来自球员,水平来自球队。',
      l7: '相关模拟', l7p: '每场比赛模拟 {0} 次:共享的得分冲击、比赛剧本、谁出场、目标怎么分、接球、码数、达阵。四分卫的数据就是接球手数据之和。',
    },
    en: {
      board: 'Board', matchups: 'Matchup room', defenses: 'Defense DNA', lineup: 'Lineup', model: 'Model & backtest',
      week: 'Week {0}', boardT: 'Week {0} <mark>board</mark>',
      boardP: 'Every number comes off one pipeline: market-implied points → team volume and efficiency → player opportunity share → value of each opportunity → matchup tilt → reconciliation to team totals → {0} full-game simulations. Open any player to see where the number came from.',
      kMae: 'Backtest mean error', kNaive: 'naive baseline {0}', kPlayers: 'Players this week', kSims: 'Sims per game', kData: 'Data through',
      wkN: 'Week {0}', search: 'Search player / team', pos: 'Position', all: 'All', sortBy: 'Sort',
      sProj: 'Projection', sFloor: 'Floor', sCeil: 'Ceiling', sEnv: 'Environment', sVal: 'Vs season average',
      player: 'Player', proj: 'Proj', range: 'Floor – ceiling (yard-line ruler)', floor: 'Floor', ceil: 'Ceiling', implied: 'Team implied',
      env: 'Env', vsPos: 'Opp vs pos', line: 'Projected line', more: 'Show {0} more', none: 'No players match',
      lgBand: '10–90% range', lgCore: '25–75% range', lgMed: 'Median', lgMean: 'Projected mean',
      envTip: 'How many points this projection would change if market, opposing defense, matchup tilt and weather were all neutral.',
      vsTip: '{0} defense vs {1}: opposing players finish {2} pts/game against their own recent norm (n={3}), {4} most generous in the league.',
      consT: 'Consensus feed', consB: '{0}: this week\'s outside consensus is clearly broken ({1} yards per catch and {2} per carry for the team; no team in the archive passed 14.5 and 6.0), so it is not used: this week the team\'s consensus column, and the anchor of its published numbers, is ESPN\'s projection instead (ESPN gives PPR only; half-PPR and standard subtract our projected catches).',
      stale: 'Injury report', staleB: 'The latest published injury report is week {0}. Week {1} designations post Wednesday to Friday; statuses marked "?" are carried over and their play probability is discounted from history. Re-run the pipeline to refresh.',
      espnB: 'Injury statuses come from the ESPN injury list (updated {0} UTC), cross-checked against the consensus feed: when one lists a player out and the other still projects a full game, he is treated as questionable. These are midweek designations and will move when the official Friday report posts; re-run the pipeline to refresh.',
      q: 'Questionable', d: 'Doubtful', o: 'Out', pPlay: 'plays {0}%',
      close: 'Close', projected: 'Projected', dist: 'Score distribution', distS: '{1} draws from {0} simulations', dnp: 'inactive {0}%',
      p10: 'Floor 10%', p25: '25%', p50: 'Median', p75: '75%', p90: 'Ceiling 90%',
      statline: 'Projected line', why: 'Where this number comes from', whyS: 'points the projection would move if the factor were neutral',
      fMarket: 'Market', fDefense: 'Opp defense', fTilt: 'Matchup tilt', fWeather: 'Weather', fAbs: 'Absences',
      matchup: 'Matchup breakdown', matchupS: 'yards the defense allows over expected × how this player is used',
      usage: 'Role and usage', recent: 'Recent games', addRoster: 'Add to my roster', inRoster: 'In roster', remove: 'Remove',
      tsh: 'Target share', csh: 'Carry share', snap: 'Snap rate', now: 'This week', recentS: 'Last 3', longS: 'Long run', adot: 'aDOT',
      rz: 'Red-zone looks/g', ez: 'End-zone targets/g', gl: 'Inside-5 carries/g', skill: 'Efficiency vs expected',
      depthBL: 'Behind', depthSH: 'Short 1–9', depthMD: 'Mid 10–19', depthDP: 'Deep 20+', left: 'Left', middle: 'Middle', right: 'Right',
      useShare: 'usage {0}%', defAllow: 'defense {0}', posGroup: 'Position', depthGroup: 'Depth of target', sideGroup: 'Side of field',
      softer: 'allows more', tougher: 'allows less', tiltW: 'Weight the model gives this signal: position {0} · depth {1} · side {2} (learnt season by season, see Model)',
      att: 'Att', cmp: 'Cmp', yds: 'Yds', td: 'TD', int: 'INT', car: 'Car', tgt: 'Tgt', rec: 'Rec', fum: 'Fum',
      fgm: 'FG made', fga: 'FG att', xpm: 'XP', dist2: 'Avg dist', sk: 'Sacks', fr: 'Fum rec', pa: 'Pts allowed',
      opp: 'Opp', wk: 'Wk', seasonAvg: 'season avg {0} ({1} g)',
      muT: 'Matchup <mark>room</mark>', muP: 'Volume, efficiency, tactical tendencies and weather for every game. Drag the weather sliders and every projection on the site recomputes.',
      spread: 'Spread', total: 'Total', kickoff: 'Kickoff', roof: 'Venue', homeWin: 'Home win',
      wxT: 'Weather', wxS: 'wind and cold move the pass/run mix only; the market total already prices the forecast', temp: 'Temp °F', wind: 'Wind mph', precip: 'Precipitation',
      dry: 'Dry', wet: 'Rain/snow', reset: 'Reset', live: 'Fetch live forecast', indoor: 'Indoor venue: weather does not apply',
      srcF: 'forecast', srcC: 'stadium climate normal ({0} games)', srcI: 'indoor', srcU: 'manual', srcL: 'live forecast (just fetched)',
      liveFail: 'This viewer blocks outside requests. The button works on a self-hosted copy; the sliders work everywhere.',
      wxEff: 'yards/target {0} · catch rate {1} · pass share {2}',
      cmpPlays: 'Plays', cmpPass: 'Pass rate', cmpDb: 'Dropbacks', cmpRun: 'Designed runs', cmpPy: 'Pass yards', cmpRy: 'Rush yards',
      cmpYpt: 'Yards/target', cmpYpc: 'Yards/carry', cmpTd: 'Offensive TD', cmpSack: 'Sack rate', cmpImp: 'Implied points', cmpSim: 'Simulated pts 10–90%',
      whenBall: '{0} offense vs {1} defense', topPlays: 'Key players', noNotes: 'No standout tactical mismatch; baseline applies.',
      nBlitzHi: '{0} blitzes on {1} of dropbacks ({2} most).', nBlitzLo: '{0} rarely blitzes: {1} ({2} highest).',
      nBlitzQb: '{0} is {1} EPA per dropback against the blitz versus not.', nBlitzQbNA: '{0} has too few charted blitz snaps; no adjustment.',
      nFunnelP: 'Opponents throw more than expected on {0} ({1} over expected, {2}): pass funnel.',
      nFunnelR: 'Opponents run more than expected on {0} ({1} fewer passes than expected): run funnel.',
      nBox8: '{0} loads the box (8+ on {1} of runs, {2}), allowing {3} yards per carry when it does.',
      nBoxLt: '{0} plays light boxes (6 or fewer on {1}, {2}), allowing {3} yards per carry there.',
      nDeep: '{0} sees a lot of deep shots ({1} of targets 20+ yards, {2}); {3} averages {4} air yards.',
      nPos: 'Offenses facing {0} send {1} a {2} larger target share than usual; the position scores {3} pts/game versus player norm ({4} most generous).',
      nPosLo: '{0} squeezes {1} target share by {2}.',
      nPress: 'Pressure mismatch: {0} generates {1} more pressure than opponents usually face, and {2} allows pressure on {3} ({4} most).',
      nRunSoft: '{0} run defense is soft: {1} yards per carry over expected, {2} in 10+ yard runs allowed.',
      nRunTough: '{0} run defense is stout: {1} per carry versus expected, stuff rate {2}.',
      nPassSoft: '{0} pass defense is soft: {1} yards per target over expected.', nPassTough: '{0} pass defense is stingy: {1} per target versus expected.',
      nScriptF: '{0} favored by {1}: more running with the lead, projected pass rate {2}.', nScriptD: '{0} getting {1}: chasing points, projected pass rate {2}.',
      nWx: 'Weather: wind {0} mph, {1}°F{2}. Yards per target {3}, pass share {4}.',
      nPA: '{0} uses play-action on {1} ({2}) and motion on {3}.',
      defT: 'Defense <mark>DNA</mark>', defP: 'Habits and weak spots of all 32 defenses. Tendencies are raw rates; "vs expected" columns already remove the strength of the offenses faced. Click a header to sort.',
      gTend: 'Tendencies', gAdj: 'Allowed vs opponent norm (schedule-adjusted)', gFun: 'Target-share funnel', gDvp: 'Points over player norm',
      cBlitz: 'Blitz', cPress: 'Pressure', cBox: 'Avg box', cBox8: '8+ box', cBoxL: 'Light box', cAdot: 'aDOT faced', cDeep: 'Deep rate',
      cYpt: 'Yds/tgt', cYpc: 'Yds/car', cTd: 'TD', cSack: 'Sacks', cInt: 'INT', team: 'Team',
      scLo: 'allows less', scHi: 'allows more', scSeq: 'low → high', rank: '{0} of 32',
      dvpNote: 'Plainly: defense-vs-position carries no leftover signal once the model has run. In the backtest, a defense\'s past points-over-norm at a position correlates about 0 with the next game\'s projection error (10,000+ player-games), so it is shown for scouting and gets no extra weight.',
      luT: 'Lineup <mark>optimizer</mark>', luP: 'Add your players and set the starters by expected value, floor or ceiling. Compare any two players on the odds of outscoring each other. Players in the same game stay correlated in the simulation.',
      myRoster: 'My roster', example: 'Example roster. Add or remove anyone and it is saved as yours.', addPh: 'Type a name to add…',
      slots: 'Starting slots', mode: 'Optimize for', mMean: 'Expected', mFloor: 'Safe floor', mCeil: 'Ceiling',
      optimal: 'Optimal starters', bench: 'Bench', totalP: 'Starter total', expTot: 'expected', empty: 'empty', clear: 'Clear roster',
      h2h: 'Start / sit', h2hS: 'same simulations for both; inactive scores 0', pick: 'Pick a player…', beats: 'chance to outscore', vs: 'vs',
      modelT: 'Model & <mark>backtest</mark>',
      modelP: 'Hashmark first projects independently with a structural seven-layer model, then benchmarks and blends it with the industry consensus. Every accuracy number is walk-forward: a week is projected using only games that kicked off before it. Hyper-parameters were tuned on {0} only; {1} is an untouched test season.',
      layersT: 'How the model is built', accT: 'Independent model vs naive baselines (walk-forward)', accS: 'players projected ≥ 5 who played, week 2 onward',
      aPos: 'Pos', aN: 'n', aModel: 'Model', aEwm: 'Recent weighted avg', aSeason: 'Season avg', aLast4: 'Last 4', aGain: 'vs best baseline', aR: 'Corr r', aBias: 'Bias',
      mae: 'mean absolute error', weeklyT: '{0} week by week', weeklyS: 'mean absolute error (PPR), lower is better', naive: 'Naive baseline',
      calT: 'Distribution calibration', calS: 'share of actual scores landing in each decile of the simulated distribution; perfect is 10% per bar',
      cov: '80% interval coverage', below: 'below floor', above: 'above ceiling', target: 'target',
      ksT: 'Kickers and defenses', labT: 'Weather lab', labS: '{2} team-games, {0}–{1}; each compared with that team\'s own season average',
      labY: 'change vs team season average', lab_ypt: 'Pass yards/att', lab_cr: 'Completion rate', lab_db_share: 'Pass share', lab_ypc: 'Yards/carry', lab_fg: 'FG accuracy', lab_mkt: 'Points / implied',
      coefT: 'Estimated effects', perMph: 'per mph above 8', perDeg: 'per °F below 40', wetGame: 'wet game', used: 'in the model', notUsed: 'not significant, zeroed',
      mktNote: 'The market row: even after closing lines price the weather, windy games still land slightly under their implied total. The model leaves the scoring level alone and only shifts the pass/run mix.',
      honestT: 'What the data would not confirm, I did not add', honest1: 'Defense-vs-position has no leftover signal beyond the model: correlation about 0. Most "this defense can\'t cover slot receivers" is opponent quality and noise.',
      honest2: 'The matchup tilt weights are learnt from data: {0}. The signal is weak, so its effect on projections is kept small.',
      honest3: 'Blending the model with naive averages did not improve out-of-sample error, so it is not used.',
      honest4: 'Most single-week fantasy variance is not predictable. Mean error here is about {0} points; the best public projections sit in the same range. Use the floor and ceiling, not just the mean.',
      coefTeam: 'Team-layer regressions (standardised betas)', trackT: 'Past projections vs actual', trackS: '{0} season, players projected ≥ 7 before kickoff', actual: 'Actual', diff: 'Diff',
      srcT: 'Sources and freshness', src1: 'nflverse open data: play-by-play, weekly player stats, snap counts, injury reports, rosters; FTN charting (blitz, box count, play-action, motion).',
      src2: 'Market: the nflverse schedule, overwritten with the current ESPN line for games not yet played. This week\'s injuries: the ESPN injury list. Weather: Open-Meteo forecast for the kickoff window, falling back to the stadium\'s same-month history.',
      src3: '{2} offensive plays and {3} player-games across {0}–{1}. Generated {4} UTC.',
      foot: 'Hashmark · open data, original model · for entertainment and research, not betting advice.',
      l1: 'Market anchor', l1p: 'Spread and total become implied points per team: the strongest public prior, already aware of injuries, opponent and forecast.',
      l2: 'Team volume and efficiency', l2p: 'Twelve small regressions turn team form, the starting QB\'s own history, schedule-adjusted opposing defense and the market into dropbacks, runs, yards per target and touchdowns.',
      l3: 'Opportunity share', l3p: 'Target and carry shares from a fast and a slow clock plus snap trend; re-allocated by position group around absences; the defense\'s positional funnel acts on volume.',
      l4: 'Pricing each opportunity', l4p: 'Every target and carry gets a league-expected yardage and touchdown rate from air yards and field position; persistent over-performance is an empirical-Bayes skill term.',
      l5: 'Matchup tilt', l5p: 'Yards over expected the defense allows by position, depth and side of field, dotted with the player\'s own usage profile. Weights are learnt from history.',
      l6: 'Top-down reconciliation', l6p: 'Player lines are scaled so they add up to the team totals of layer 2: shape from players, level from the team.',
      l7: 'Correlated simulation', l7p: 'Each game is played {0} times: shared scoring shock, game script, who is active, target split, catches, yards, touchdowns. The QB\'s line is the sum of his receivers\'.',
    },
  };
  const t = (k, ...a) => { let s = (L[S.lang][k] ?? L.en[k] ?? k); a.forEach((v, i) => { s = s.split('{' + i + '}').join(v); }); return s; };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const f1 = (v) => (v == null || !isFinite(v) ? '–' : (+v).toFixed(1));
  const f0 = (v) => (v == null || !isFinite(v) ? '–' : Math.round(v).toString());
  const f2 = (v) => (v == null || !isFinite(v) ? '–' : (+v).toFixed(2));
  const pct = (v, d = 0) => (v == null || !isFinite(v) ? '–' : (v * 100).toFixed(d) + '%');
  const sgn = (v, txt) => (+txt === 0 ? '' : v > 0 ? '+' : '−') + txt;
  const sg = (v, d = 1) => (v == null || !isFinite(v) ? '–' : sgn(v, Math.abs(v).toFixed(d)));
  const sgp = (v, d = 0) => (v == null || !isFinite(v) ? '–' : sgn(v, Math.abs(v * 100).toFixed(d)) + '%');
  const ord = (n) => { if (S.lang === 'zh') return String(n); const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const W = () => ({ ppr: 1, half: 0.5, std: 0 }[S.fmt]);
  const FMT = { ppr: 'PPR', half: 'Half', std: 'Std' };

  /* ------------------------------------------------------------------ data access */
  const PBY = new Map(H.players.map((p) => [p.id, p]));
  const GBY = new Map(H.games.map((g) => [g.id, g]));
  const sideOf = (p) => { const g = GBY.get(p.game); return g ? g.sides[g.away === p.team ? 0 : 1] : null; };
  const isIndoor = (g) => g.roof === 'dome' || g.roof === 'closed';
  const coef = H.weather.coef;
  const wmult = (k, w) => { const c = coef[k] || {}; return clamp(1 + (c.wind || 0) * Math.max(w.wind - 8, 0) + (c.cold || 0) * Math.max(40 - w.temp, 0) + (c.precip || 0) * (w.precip || 0), 0.6, 1.2); };
  const curWx = (g) => S.wx[g.id] || g.wx;

  /* weather override -> stat ratios for one side */
  function ratios(g, side) {
    const o = S.wx[g.id], i = g.sides.indexOf(side), x = S.tx[g.id + '|' + i], wxOn = o && !isIndoor(g), tx = x ? tacRatios(g, i, x) : null;
    if (!wxOn && !tx) return null;
    let rypt = 1, rcr = 1, rdbm = 1, rypc = 1;
    if (wxOn) { rypt = wmult('ypt', o) / side.wm.ypt; rcr = wmult('cr', o) / side.wm.cr; rdbm = wmult('db_share', o) / side.wm.db; }
    const P = side.db + side.runs;
    let db2 = clamp(side.db * rdbm, 18, 55), runs2 = Math.max(P - db2, 8);
    if (tx) { runs2 = clamp(runs2 * tx.rrun + tx.dpr * -P, 8, P - 18); db2 = P - runs2; rypt *= tx.rypt; rypc = tx.rypc; }
    const pt2 = clamp(side.ptd_share * Math.pow(rypt, 1.5) * Math.pow(rypc, -1), 0.3, 0.88);
    return { rypt, rcr, rypc, rdb: db2 / side.db, rr: runs2 / side.runs, rptd: pt2 / side.ptd_share, rrtd: (1 - pt2) / (1 - side.ptd_share), db2, runs2 };
  }
  /* opponent-deployment what-if: the offense's own splits re-mixed under an assumed blitz rate / box mix / game script (face value, unweighted) */
  function tacRatios(g, i, x) {
    const o = g.sides[i].team, sp = TAC && TAC.sp ? TAC.sp[o] : null, dp = depOf(g, i), O = tacT(o);
    if (!sp || !dp) return null;
    const b0 = dp.blitz.pred, l0 = dp.light.pred, h0 = dp.box8.pred, b = x.blitz ?? b0;
    let l = x.light ?? l0, h = x.box8 ?? h0; if (l + h > 0.98) { const k = 0.98 / (l + h); l *= k; h *= k; }
    const mix = (v, L, Hh) => L * v[0] + (1 - L - Hh) * v[1] + Hh * v[2];
    const rypt = (b * sp.yb + (1 - b) * sp.yn) / (b0 * sp.yb + (1 - b0) * sp.yn), rypc = mix(sp.yc, l, h) / mix(sp.yc, l0, h0), rrun = mix(sp.rr, l, h) / mix(sp.rr, l0, h0);
    let dpr = 0;
    if (x.script && O && O.off.sit[x.script][0] != null) { const s0 = g.sides[i]; dpr = 0.5 * (O.off.sit[x.script][0] - s0.db / (s0.db + s0.runs)); }
    return { rypt: clamp(rypt, 0.8, 1.2), rypc: clamp(rypc, 0.75, 1.3), rrun: clamp(rrun, 0.75, 1.3), dpr: clamp(dpr, -0.12, 0.12), b, l, h, b0, l0, h0 };
  }
  const stdOf = (s) => (s.py || 0) / 25 + 4 * (s.ptd || 0) - 2 * (s.int || 0) + ((s.ry || 0) + (s.rcy || 0)) / 10 + 6 * ((s.rtd || 0) + (s.rctd || 0)) - 2 * (s.fum || 0);
  /* current view of a player: stats, projection and draw scalers under the active weather */
  function view(p) {
    const g = GBY.get(p.game), side = sideOf(p);
    const base = { st: p.st, std: p.proj.std, rec: p.proj.ppr - p.proj.std, kS: 1, kR: 1 };
    if (!g || !side || p.pos === 'K' || p.pos === 'DST') return base;
    const r = ratios(g, side);
    if (!r) return base;
    const s = p.st, q = p.pos === 'QB';
    const n = {
      ...s, tg: s.tg * r.rdb, rec: s.rec * r.rdb * r.rcr, rcy: s.rcy * r.rdb * r.rypt, rctd: s.rctd * r.rptd,
      ra: q ? s.ra : s.ra * r.rr, ry: q ? s.ry : s.ry * r.rr * r.rypc, rtd: s.rtd * r.rrtd,
      pa: s.pa * r.rdb, pc: s.pc * r.rdb * r.rcr, py: s.py * r.rdb * r.rypt, ptd: s.ptd * r.rptd, int: s.int * r.rdb,
    };
    const std = Math.max(base.std + stdOf(n) - stdOf(s), 0), rec = n.rec;
    return { st: n, std, rec, kS: base.std > 0.5 ? std / base.std : 1, kR: base.rec > 0.2 ? rec / base.rec : 1 };
  }
  const proj = (p) => { const v = view(p); return v.std + W() * v.rec; };
  const baseProj = (p) => p.proj[S.fmt];
  const quant = (p, q) => { const b = p.q && p.q[S.fmt] ? p.q[S.fmt][q] : null; if (b == null) return null; const bp = baseProj(p); return bp > 0.3 ? b * proj(p) / bp : b; };
  /* per-simulation fantasy points (null when inactive in that simulation) */
  function draws(p) {
    const v = view(p), w = W(), out = new Array(p.d.length);
    for (let i = 0; i < p.d.length; i++) out[i] = p.d[i] === -999 ? null : (p.d[i] / 10) * v.kS + w * (p.r[i] / 10) * v.kR;
    return out;
  }
  const qtile = (arr, q) => { const a = arr.slice().sort((x, y) => x - y); if (!a.length) return 0; const i = (a.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i); return a[lo] + (a[hi] - a[lo]) * (i - lo); };
  const envOf = (p) => (p.why ? p.why.market + p.why.defense + p.why.tilt + p.why.weather : null);
  const dvp = (p) => (H.dvp[p.opp] && H.dvp[p.opp][p.pos]) || null;

  /* ------------------------------------------------------------------ small components */
  const posChip = (pos) => `<span class="pos ${pos}">${pos}</span>`;
  function statusTag(p) {
    if (!p.status) return '';
    const m = { Questionable: ['q', 'Q'], Doubtful: ['o', 'D'], Out: ['o', 'O'] }[p.status] || ['', p.status];
    const key = { Questionable: 'q', Doubtful: 'd', Out: 'o' }[p.status];
    const tip = `${t(key)}${p.injury ? ' · ' + p.injury : ''}\n${t('pPlay', Math.round(p.p_play * 100))}`;
    return `<span class="tag ${m[0]}" data-tip="${esc(tip)}">${m[1]}${p.stale ? '?' : ''} ${Math.round(p.p_play * 100)}%</span>`;
  }
  /* the 6-point window most likely to contain the result, and the simulated chance that it does */
  function win3(p) {
    const q = p.q && p.q[S.fmt]; if (!q || q.ml == null || q.mlp == null) return null;
    const bp = baseProj(p), c = q.ml * (bp > 0.3 ? proj(p) / bp : 1);
    return { lo: Math.max(c - 3, 0), hi: c + 3, p: q.mlp };
  }
  function ruler(p, max) {
    const a = quant(p, 'q10'), b = quant(p, 'q25'), c = quant(p, 'q50'), d = quant(p, 'q75'), e = quant(p, 'q90'), m = proj(p), w = win3(p);
    if (a == null) return '';
    const x = (v) => clamp(v / max * 100, 0, 100).toFixed(1);
    const tip = `${t('floor')} ${f1(a)} · ${t('p50')} ${f1(c)} · ${t('ceil')} ${f1(e)}${w ? '\n' + t('w3Tip', f1(w.lo), f1(w.hi), pct(w.p)) : ''}`;
    return `<div class="ruler" style="--tick:${(5 / max * 100).toFixed(3)}%" data-tip="${tip}">
      <span class="band" style="left:${x(a)}%;width:${(x(e) - x(a)).toFixed(1)}%"></span>
      <span class="core" style="left:${x(b)}%;width:${(x(d) - x(b)).toFixed(1)}%"></span>
      ${w ? `<span class="w3" style="left:${x(w.lo)}%;width:${(x(w.hi) - x(w.lo)).toFixed(1)}%"></span>` : ''}
      <span class="med" style="left:${x(c)}%"></span><span class="mean" style="left:${x(m)}%"></span></div>`;
  }
  const rulerAxis = (max) => `<div class="ruler-ax">${Array.from({ length: Math.floor(max / 10) + 1 }, (_, i) => `<span style="left:${(i * 10 / max * 100).toFixed(1)}%">${i * 10}</span>`).join('')}</div>`;
  function lineOf(p) {
    const s = view(p).st;
    if (p.pos === 'QB') return `${f0(s.py)} ${t('yds')} · ${f1(s.ptd)} ${t('td')} · ${f1(s.int)} ${t('int')} · ${f0(s.ry)} ${S.lang === 'zh' ? '冲球码' : 'rush'}`;
    if (p.pos === 'RB') return `${f1(s.ra)} ${t('car')} · ${f0(s.ry)} ${t('yds')} · ${f1(s.rec)} ${t('rec')} · ${f0(s.rcy)} · ${f2(s.rtd + s.rctd)} ${t('td')}`;
    if (p.pos === 'K') return `${f1(s.fgm)}/${f1(s.fga)} FG · ${f1(s.xpm)} XP`;
    if (p.pos === 'DST') return `${f1(s.sk)} ${t('sk')} · ${f1(s.int)} ${t('int')} · ${f1(s.pa)} ${t('pa')}`;
    return `${f1(s.tg)} ${t('tgt')} · ${f1(s.rec)} ${t('rec')} · ${f0(s.rcy)} ${t('yds')} · ${f2(s.rctd)} ${t('td')}`;
  }
  const kick = (g) => { const d = new Date(g.kickoff); const loc = S.lang === 'zh' ? 'zh-CN' : 'en-US'; return isNaN(d) ? `${g.day} ${g.time}` : d.toLocaleString(loc, { weekday: 'short', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }); };
  function wxLabel(g) {
    if (isIndoor(g)) return S.lang === 'zh' ? '室内' : 'Indoor';
    const w = curWx(g);
    return `${f0(w.temp)}° · ${f0(w.wind)} mph${w.precip ? (S.lang === 'zh' ? ' · 雨雪' : ' · wet') : ''}`;
  }
  const lineLabel = (g) => { const s = g.spread_home; const fav = s > 0 ? g.home : g.away; return s === 0 ? 'PK' : `${fav} −${Math.abs(s).toFixed(1)}`; };
  /* ---- original artwork: team marks, player avatars, weather icons, field graphics ---- */
  const TC = { ARI: ['#97233F', '#FFB612'], ATL: ['#A71930', '#111111'], BAL: ['#241773', '#9E7C0C'], BUF: ['#00338D', '#C60C30'], CAR: ['#0085CA', '#101820'], CHI: ['#0B162A', '#C83803'], CIN: ['#FB4F14', '#111111'], CLE: ['#311D00', '#FF3C00'], DAL: ['#003594', '#869397'], DEN: ['#FB4F14', '#002244'], DET: ['#0076B6', '#B0B7BC'], GB: ['#203731', '#FFB612'], HOU: ['#03202F', '#A71930'], IND: ['#002C5F', '#A2AAAD'], JAX: ['#006778', '#D7A22A'], KC: ['#E31837', '#FFB81C'], LA: ['#003594', '#FFD100'], LAC: ['#0080C6', '#FFC20E'], LV: ['#1b1b1b', '#A5ACAF'], MIA: ['#008E97', '#FC4C02'], MIN: ['#4F2683', '#FFC62F'], NE: ['#002244', '#C60C30'], NO: ['#101820', '#D3BC8D'], NYG: ['#0B2265', '#A71930'], NYJ: ['#125740', '#e9efe9'], PHI: ['#004C54', '#A5ACAF'], PIT: ['#101820', '#FFB612'], SEA: ['#002244', '#69BE28'], SF: ['#AA0000', '#B3995D'], TB: ['#D50A0A', '#34302B'], TEN: ['#0C2340', '#4B92DB'], WAS: ['#5A1414', '#FFB612'] };
  const tc = (tm) => TC[tm] || ['#3d4f60', '#b9c4cf'];
  const PH = window.HM_PHOTOS || { faces: {}, logos: {} };
  /* sprite tiles are placed in percentages, so they stay aligned at whatever size CSS gives the box */
  const rowsOf = (m, cols) => Math.max(1, Math.ceil(Object.keys(m).length / cols));
  const FR = rowsOf(PH.faces, PH.cols || 1), LR = rowsOf(PH.logos, PH.lcols || 1);
  const tile = (i, cols, rows) => `background-size:${cols * 100}% ${rows * 100}%;background-position:${cols > 1 ? (i % cols) / (cols - 1) * 100 : 0}% ${rows > 1 ? Math.floor(i / cols) / (rows - 1) * 100 : 0}%`;
  function badge(tm, size = 32) {
    if (PH.logos[tm] != null) return `<span class="lg" role="img" aria-label="${tm}" style="width:${size}px;height:${size}px;${tile(PH.logos[tm], PH.lcols, LR)}"></span>`;
    const [a, b] = tc(tm), f = tm.length > 2 ? 13 : 15;
    return `<svg class="bdg" width="${size}" height="${size}" viewBox="0 0 40 40" role="img" aria-label="${tm}"><path d="M20 2 35 7v13c0 9-6.4 14.6-15 18C11.4 34.6 5 29 5 20V7z" fill="${a}"/><path d="M20 2 35 7v6L5 25v-5V7z" fill="${b}" opacity=".9"/><path d="M20 2 35 7v13c0 9-6.4 14.6-15 18C11.4 34.6 5 29 5 20V7z" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="1.2"/><text x="20" y="25.5" text-anchor="middle" font-size="${f}" font-weight="800" fill="#fff" stroke="rgba(0,0,0,.55)" stroke-width="2.4" paint-order="stroke" style="font-family:var(--display);letter-spacing:.04em">${tm}</text></svg>`;
  }
  function avatar(p, size = 40) {
    const [a, b] = tc(p.team);
    const fig = p.pos === 'DST'
      ? '<path d="M24 9 37 13.500v10c0 8-5.5 12.5-13 15.5-7.5-3-13-7.5-13-15.500v-10z" fill="rgba(255,255,255,.92)"/><path d="M24 15v18M17 21h14" stroke="rgba(0,0,0,.35)" stroke-width="2.5"/>'
      : '<circle cx="24" cy="18.5" r="8.2" fill="rgba(255,255,255,.94)"/><path d="M7 48c0-11 7.6-17.5 17-17.500S41 37 41 48z" fill="rgba(255,255,255,.94)"/><path d="M17.500 33.500 24 40l6.500-6.5" fill="none" stroke="rgba(0,0,0,.22)" stroke-width="2"/>';
    const fi = PH.faces[p.id], li = PH.logos[p.team];
    const photo = fi != null ? `<i class="ph" style="${tile(fi, PH.cols, FR)}"></i>` : p.pos === 'DST' && li != null ? `<i class="ph dl" style="${tile(li, PH.lcols, LR)}"></i>` : '';
    return `<span class="av ${p.pos}" style="width:${size}px;height:${size}px"><svg viewBox="0 0 48 48" aria-hidden="true"><rect width="48" height="48" fill="${a}"/><path d="M0 48 48 0v20L20 48z" fill="${b}" opacity=".85"/>${fig}</svg>${photo}</span>`;
  }
  const who = (p, sub) => `<div class="whoin">${avatar(p, 44)}<div><b>${esc(p.name)}</b><div class="sub">${posChip(p.pos)}<span>${sub}</span>${statusTag(p)}</div></div></div>`;
  function wxKind(g) {
    if (isIndoor(g)) return 'dome';
    const w = curWx(g);
    if (w.precip) return w.temp <= 33 ? 'snow' : 'rain';
    if (w.wind >= 15) return 'wind';
    if ((g.wx.precip_prob || 0) >= 45 && !S.wx[g.id]) return 'cloud';
    return w.temp <= 36 ? 'cold' : 'sun';
  }
  function wxIcon(g, size = 20) {
    const k = wxKind(g), cloud = '<path d="M7 17.500h10a4 4 0 0 0 .6-7.960A5.500 5.500 0 0 0 7.100 10.600 3.500 3.500 0 0 0 7 17.500z"/>';
    const body = {
      sun: '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.500v2.500M12 19v2.500M2.500 12H5M19 12h2.500M5.300 5.300l1.800 1.800M16.900 16.900l1.800 1.800M5.300 18.700l1.800-1.800M16.900 7.100l1.800-1.800"/>',
      cloud,
      rain: cloud.replace('17.500h10', '14.500h10').replace('17.500z', '14.500z') + '<path d="M8.500 17.500 7.500 20.500M12.500 17.500l-1 3M16.500 17.500l-1 3"/>',
      snow: cloud.replace('17.500h10', '14.500h10').replace('17.500z', '14.500z') + '<path d="M8 18.500v.01M12 20v.01M16 18.500v.01M10 21.500v.01M14 21.500v.01" stroke-width="2.400"/>',
      wind: '<path d="M3 9h10.500a2.750 2.750 0 1 0-2.750-2.750M3 13h15a2.750 2.750 0 1 1-2.750 2.750M3 17h7"/>',
      cold: '<path d="M12 2.500v19M4 7l16 10M20 7 4 17M9.500 4l2.500 2 2.500-2M9.500 20l2.500-2 2.500 2"/>',
      dome: '<path d="M3 18.500a9 9 0 0 1 18 0zM2 18.500h20M12 9.500v9M7.500 11.500l1.500 7M16.500 11.500l-1.500 7"/>',
    }[k];
    return `<svg class="wxi ${k}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  }
  /* a football field in perspective, generated: sidelines converge, yard lines bunch toward the far end */
  function fieldArt() {
    const W0 = 1200, H0 = 420, hz = -120, L = [], x = (u, y) => W0 / 2 + (u - 0.5) * W0 * 1.500 * ((y - hz) / (H0 - hz));
    for (let i = 0; i <= 12; i++) {
      const y = H0 - (H0 - 20) * (1 - Math.pow(0.800, i)) / (1 - Math.pow(0.800, 12)), o = (0.340 - i * 0.020).toFixed(3);
      L.push(`<line x1="${x(0, y).toFixed(1)}" x2="${x(1, y).toFixed(1)}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke-opacity="${o}"/>`);
      [0.380, 0.620].forEach((u) => L.push(`<line x1="${(x(u, y) - 7).toFixed(1)}" x2="${(x(u, y) + 7).toFixed(1)}" y1="${(y - 9 + i * 0.5).toFixed(1)}" y2="${(y - 9 + i * 0.5).toFixed(1)}" stroke-opacity="${o}" stroke-width="3"/>`));
    }
    [0, 1].forEach((u) => L.push(`<line x1="${x(u, H0)}" x2="${x(u, 20)}" y1="${H0}" y2="20" stroke-opacity=".3" stroke-width="2.5"/>`));
    return `<svg viewBox="0 0 ${W0} ${H0}" preserveAspectRatio="xMidYMax slice" stroke="currentColor" stroke-width="1.5" fill="none">${L.join('')}</svg>`;
  }
  const pageHero = (title, p, side = '') => `<header class="phero"><div class="pfield" aria-hidden="true">${fieldArt()}</div><div class="ptext"><h1>${title}</h1><p>${p}</p></div>${side}</header>`;
  function gameTile(g, pressed) {
    return `<button type="button" class="gt" data-game="${g.id}" aria-pressed="${pressed}" style="--a:${tc(g.away)[0]};--h:${tc(g.home)[0]}">
      <div class="t">${badge(g.away, 30)}<span>${g.away}</span><b>${f1(g.sides[0].implied)}</b></div>
      <div class="t">${badge(g.home, 30)}<span>${g.home}</span><b>${f1(g.sides[1].implied)}</b></div>
      <div class="m"><span>${lineLabel(g)} · ${f1(g.total)}</span><span class="wxl">${wxIcon(g, 16)}${wxLabel(g)}</span></div></button>`;
  }
  /* diverging colour for a log-ratio (0 = neutral). Blue = allows less, red = allows more. */
  function heat(v, span) {
    const x = clamp(v / span, -1, 1), a = Math.abs(x);
    const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
    if (a < 0.12) return { bg: css('--mid'), dark: false };
    if (x < 0) return a > 0.55 ? { bg: css('--lo'), dark: true } : { bg: css('--lo-2'), dark: isDark() };
    return a > 0.55 ? { bg: css('--hi'), dark: true } : { bg: css('--hi-2'), dark: isDark() };
  }
  function seqHeat(rank) {
    const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
    const q = rank <= 6 ? 4 : rank <= 13 ? 3 : rank <= 22 ? 2 : 1;
    return { bg: css('--seq-' + q), dark: isDark() ? q <= 3 : q === 4 };
  }
  const isDark = () => { const a = document.documentElement.getAttribute('data-theme'); return a ? a === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };

  /* ------------------------------------------------------------------ charts (inline SVG) */
  function histogram(vals, mean, dnp) {
    if (!vals.length) return '';
    const max = Math.max(10, Math.ceil(Math.max(...vals, mean) / 5) * 5), step = max <= 20 ? 1.25 : 2.5, n = Math.round(max / step);
    const bins = new Array(n).fill(0);
    vals.forEach((v) => { bins[clamp(Math.floor(Math.max(v, 0) / step), 0, n - 1)]++; });
    const top = Math.max(...bins), Wd = 620, Ht = 170, pl = 8, pb = 22, bw = (Wd - pl * 2) / n;
    const bars = bins.map((c, i) => {
      const h = c / top * (Ht - pb - 30), x = pl + i * bw + 1, y = Ht - pb - h;
      const tip = `${(i * step).toFixed(step < 2 ? 2 : 1)}–${((i + 1) * step).toFixed(step < 2 ? 2 : 1)}: ${(c / vals.length * 100).toFixed(1)}%`;
      return `<path d="M${x},${Ht - pb}V${y + 3}q0,-3 3,-3h${Math.max(bw - 8, 1)}q3,0 3,3V${Ht - pb}z" fill="var(--band-core)" data-tip="${tip}"/>`;
    }).join('');
    const ticks = []; for (let v = 0; v <= max; v += max <= 20 ? 5 : 10) ticks.push(`<text x="${pl + v / max * (Wd - pl * 2)}" y="${Ht - 6}" text-anchor="middle">${v}</text>`);
    const mx = pl + mean / max * (Wd - pl * 2);
    return `<svg viewBox="0 0 ${Wd} ${Ht}" width="100%" role="img" aria-label="${t('dist')}">
      <line class="ax" x1="${pl}" x2="${Wd - pl}" y1="${Ht - pb}" y2="${Ht - pb}"/>${bars}
      <line x1="${mx}" x2="${mx}" y1="20" y2="${Ht - pb}" stroke="var(--ink)" stroke-width="2"/>
      <circle cx="${mx}" cy="20" r="5" fill="var(--flag)" stroke="var(--ink)" stroke-width="2"/>
      <text x="${mx + (mx > Wd - 120 ? 6 : -6)}" y="12" text-anchor="${mx > Wd - 120 ? 'end' : 'start'}" style="fill:var(--ink);font-weight:700;font-size:13px">${f1(mean)}${dnp > 0.03 ? ' · ' + t('dnp', Math.round(dnp * 100)) : ''}</text>
      ${ticks.join('')}</svg>`;
  }
  function lineChart(rows) {
    const Wd = 640, Ht = 230, pl = 36, pr = 96, pt = 14, pb = 28;
    const ys = rows.flatMap((r) => [r.model, r.naive]), lo = Math.floor(Math.min(...ys) * 2) / 2 - 0.5, hi = Math.ceil(Math.max(...ys) * 2) / 2 + 0.5;
    const x = (i) => pl + i / Math.max(rows.length - 1, 1) * (Wd - pl - pr), y = (v) => pt + (hi - v) / (hi - lo) * (Ht - pt - pb);
    const path = (k) => rows.map((r, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(r[k]).toFixed(1)}`).join('');
    let grid = ''; for (let v = Math.ceil(lo); v <= hi; v += 1) grid += `<line class="gridl" x1="${pl}" x2="${Wd - pr}" y1="${y(v)}" y2="${y(v)}"/><text x="${pl - 6}" y="${y(v) + 3}" text-anchor="end">${v}</text>`;
    const xl = rows.map((r, i) => `<text x="${x(i)}" y="${Ht - 8}" text-anchor="middle">${r.week}</text>`).join('');
    const hit = rows.map((r, i) => `<rect x="${x(i) - 14}" y="${pt}" width="28" height="${Ht - pt - pb}" fill="transparent" data-tip="${t('wkN', r.week)} · n=${r.n}\nHashmark ${r.model.toFixed(2)}\n${t('naive')} ${r.naive.toFixed(2)}"/>`).join('');
    const last = rows[rows.length - 1], ly1 = y(last.model), ly2 = y(last.naive), sep = Math.abs(ly1 - ly2) < 13 ? (ly1 < ly2 ? -7 : 7) : 0;
    const dots = (k, c) => rows.map((r, i) => `<circle cx="${x(i)}" cy="${y(r[k])}" r="4" fill="${c}" stroke="var(--surface)" stroke-width="2"/>`).join('');
    return `<svg viewBox="0 0 ${Wd} ${Ht}" width="100%" role="img" aria-label="${t('weeklyS')}">${grid}${xl}
      <path d="${path('naive')}" fill="none" stroke="var(--s2)" stroke-width="2" stroke-linejoin="round"/>
      <path d="${path('model')}" fill="none" stroke="var(--s1)" stroke-width="2" stroke-linejoin="round"/>
      ${dots('naive', 'var(--s2)')}${dots('model', 'var(--s1)')}
      <text x="${Wd - pr + 10}" y="${ly1 + 4 + sep}" style="fill:var(--ink);font-weight:700">Hashmark ${last.model.toFixed(2)}</text>
      <text x="${Wd - pr + 10}" y="${ly2 + 4 - sep}" style="fill:var(--ink)">${t('naive')} ${last.naive.toFixed(2)}</text>${hit}</svg>`;
  }
  function decileChart(dec) {
    const Wd = 640, Ht = 190, pl = 36, pt = 12, pb = 26, bw = (Wd - pl - 8) / 10, hi = Math.max(0.16, Math.max(...dec) + 0.02);
    const y = (v) => pt + (hi - v) / hi * (Ht - pt - pb);
    const bars = dec.map((v, i) => { const X = pl + i * bw + 3, w = Math.min(bw - 6, 40), Y = y(v); return `<path d="M${X},${y(0)}V${Y + 4}q0,-4 4,-4h${w - 8}q4,0 4,4V${y(0)}z" fill="var(--s1)" data-tip="${i * 10}–${i * 10 + 10}%: ${(v * 100).toFixed(1)}%"/>`; }).join('');
    const xl = dec.map((v, i) => `<text x="${pl + i * bw + 3 + Math.min(bw - 6, 40) / 2}" y="${Ht - 8}" text-anchor="middle">${i * 10}–${i * 10 + 10}</text>`).join('');
    let grid = ''; [0, 0.05, 0.1, 0.15].forEach((v) => { grid += `<line class="gridl" x1="${pl}" x2="${Wd - 8}" y1="${y(v)}" y2="${y(v)}"/><text x="${pl - 6}" y="${y(v) + 3}" text-anchor="end">${v * 100}%</text>`; });
    return `<svg viewBox="0 0 ${Wd} ${Ht}" width="100%" role="img" aria-label="${t('calT')}">${grid}${bars}
      <line x1="${pl}" x2="${Wd - 8}" y1="${y(0.1)}" y2="${y(0.1)}" stroke="var(--ink)" stroke-width="2"/>
      <text x="${Wd - 10}" y="${y(0.1) - 5}" text-anchor="end" style="fill:var(--ink);font-weight:700">${t('target')} 10%</text>${xl}</svg>`;
  }
  function doseChart(rows) {
    const Wd = 640, Ht = 210, pl = 44, pt = 14, pb = 40, bw = (Wd - pl - 10) / rows.length;
    const ext = Math.max(0.03, ...rows.map((r) => Math.abs(r.rel) + r.se * 2)) * 1.1, y = (v) => pt + (ext - v) / (2 * ext) * (Ht - pt - pb);
    const step = ext > 0.08 ? 0.04 : 0.02; let grid = '';
    for (let v = -Math.floor(ext / step) * step; v <= ext + 1e-9; v += step) grid += `<line class="${Math.abs(v) < 1e-9 ? 'ax' : 'gridl'}" x1="${pl}" x2="${Wd - 10}" y1="${y(v)}" y2="${y(v)}"/><text x="${pl - 6}" y="${y(v) + 3}" text-anchor="end">${sgp(v)}</text>`;
    const bars = rows.map((r, i) => {
      const cx = pl + i * bw + bw / 2, w = Math.min(24, bw - 10), y0 = y(0), y1 = y(r.rel), up = r.rel >= 0, h = Math.max(Math.abs(y1 - y0), 1), rr = Math.min(4, h);
      const d = up ? `M${cx - w / 2},${y0}V${y1 + rr}q0,-${rr} ${rr},-${rr}h${w - 2 * rr}q${rr},0 ${rr},${rr}V${y0}z` : `M${cx - w / 2},${y0}V${y1 - rr}q0,${rr} ${rr},${rr}h${w - 2 * rr}q${rr},0 ${rr},-${rr}V${y0}z`;
      return `<path d="${d}" fill="var(--s1)" data-tip="${r.bin}: ${sgp(r.rel, 1)} ± ${(r.se * 100).toFixed(1)}\nn=${r.n}"/>
        <line x1="${cx}" x2="${cx}" y1="${y(r.rel + r.se)}" y2="${y(r.rel - r.se)}" stroke="var(--ink)" stroke-width="1.5"/>
        <text x="${cx}" y="${Ht - 22}" text-anchor="middle" style="fill:var(--ink)">${r.bin}</text><text x="${cx}" y="${Ht - 8}" text-anchor="middle">n=${r.n}</text>`;
    }).join('');
    return `<svg viewBox="0 0 ${Wd} ${Ht}" width="100%" role="img" aria-label="${t('labY')}">${grid}${bars}</svg>`;
  }

  /* ------------------------------------------------------------------ BOARD */
  function boardRows() {
    const q = S.q.trim().toLowerCase();
    let rows = H.players.filter((p) => (S.pos === 'ALL' ? p.pos !== 'K' && p.pos !== 'DST' : S.pos === 'FLEX' ? ['RB', 'WR', 'TE'].includes(p.pos) : p.pos === S.pos)
      && (!S.game || p.game === S.game) && (!q || p.name.toLowerCase().includes(q) || p.team.toLowerCase() === q || p.opp.toLowerCase() === q));
    const key = { proj: (p) => proj(p), floor: (p) => quant(p, 'q10') ?? 0, ceil: (p) => quant(p, 'q90') ?? 0, env: (p) => envOf(p) ?? -99, edge: (p) => rawGap(p) ?? -99, edgeDn: (p) => -(rawGap(p) ?? 99), val: (p) => (p.avg ? proj(p) - p.avg[S.fmt] : -99), sure: (p) => { const w = win3(p); return w ? w.p + (proj(p) >= 5 ? 1 : 0) : -1; } }[S.sort];
    return rows.map((p) => [key(p), p]).sort((a, b) => b[0] - a[0]).map((x) => x[1]);
  }
  function zoneField(D, p) {
    const dk = ['dp', 'md', 'sh', 'bl'], dl = ['depthDP', 'depthMD', 'depthSH', 'depthBL'], ui = [3, 2, 1, 0], hs = [64, 56, 56, 34], Wd = 600;
    let y = 6, out = '';
    dk.forEach((k, i) => {
      const a = D['cell_' + k], h = heat(a, 0.25), ink = h.dark ? '#fff' : 'var(--ink)', u = p.use.depth[ui[i]], hh = hs[i];
      out += `<g data-tip="${esc(t(dl[i]))}\n${t('defAllow', sgp(Math.exp(a) - 1))}\n${t('useShare', Math.round(u * 100))}"><rect x="6" y="${y}" width="${Wd - 12}" height="${hh}" rx="8" fill="${h.bg}"/>
        ${[0.2, 0.4, 0.6, 0.8].map((f) => `<line x1="${6 + f * (Wd - 12)}" x2="${6 + f * (Wd - 12)}" y1="${y + hh - 9}" y2="${y + hh - 3}" stroke="${ink}" stroke-opacity=".35" stroke-width="2"/>`).join('')}
        <text x="24" y="${y + hh / 2 + 5}" style="fill:${ink};font-size:14px;font-weight:650">${t(dl[i])}</text>
        <text x="${Wd / 2}" y="${y + hh / 2 + 9}" text-anchor="middle" style="fill:${ink};font:800 26px var(--display)">${sgp(Math.exp(a) - 1)}</text>
        <rect x="${Wd - 150}" y="${y + hh / 2 - 4}" width="${Math.max(u * 110, 2)}" height="8" rx="4" fill="${ink}" fill-opacity=".85"/>
        <text x="${Wd - 150 + Math.max(u * 110, 2) + 8}" y="${y + hh / 2 + 5}" style="fill:${ink};font-size:13px;font-weight:650">${Math.round(u * 100)}%</text></g>`;
      y += hh + 4;
    });
    out += `<text x="${Wd / 2}" y="${y + 8}" text-anchor="middle" style="font-size:11px;letter-spacing:.1em">— ${S.lang === 'zh' ? '开球线' : 'LINE OF SCRIMMAGE'} —</text>`;
    y += 18;
    ['left', 'middle', 'right'].forEach((k, i) => {
      const a = D['cell_' + k], h = heat(a, 0.25), ink = h.dark ? '#fff' : 'var(--ink)', w = (Wd - 12 - 8) / 3, x0 = 6 + i * (w + 4), u = p.use.side[i];
      out += `<g data-tip="${esc(t(k))}\n${t('defAllow', sgp(Math.exp(a) - 1))}\n${t('useShare', Math.round(u * 100))}"><rect x="${x0}" y="${y}" width="${w}" height="46" rx="8" fill="${h.bg}"/>
        <text x="${x0 + w / 2}" y="${y + 20}" text-anchor="middle" style="fill:${ink};font-size:12px">${t(k)} · ${Math.round(u * 100)}%</text>
        <text x="${x0 + w / 2}" y="${y + 39}" text-anchor="middle" style="fill:${ink};font:800 18px var(--display)">${sgp(Math.exp(a) - 1)}</text></g>`;
    });
    return `<svg class="zone" viewBox="0 0 ${Wd} ${y + 52}" width="100%" role="img" aria-label="${t('matchup')}">${out}</svg>`;
  }
  function renderBoard() {
    const m = H.meta, hd = m.headline, rows = boardRows(), shown = rows.slice(0, S.limit);
    const max = Math.max(20, Math.ceil(Math.max(...shown.map((p) => quant(p, 'q90') || 0), 10) / 10) * 10);
    const posBtns = ['ALL', 'QB', 'RB', 'WR', 'TE', 'FLEX', 'K', 'DST'].map((k) => `<button type="button" data-pos="${k}" aria-pressed="${S.pos === k}">${k === 'ALL' ? t('all') : k}</button>`).join('');
    const sorts = [['proj', 'sProj'], ['sure', 'sSure'], ['floor', 'sFloor'], ['ceil', 'sCeil'], ['edge', 'sEdge'], ['edgeDn', 'sEdgeLo'], ['env', 'sEnv'], ['val', 'sVal']].map(([k, l]) => `<option value="${k}"${S.sort === k ? ' selected' : ''}>${t(l)}</option>`).join('');
    const stars = H.players.filter((p) => p.pos !== 'K' && p.pos !== 'DST').sort((a, b) => proj(b) - proj(a)).slice(0, 3);
    const spot = `<div class="spot">${stars.map((p, i) => `<button type="button" class="star" data-pid="${p.id}" style="--a:${tc(p.team)[0]};--b:${tc(p.team)[1]}">
        <span class="no">${i + 1}</span>${avatar(p, 76)}<span class="nm">${esc(p.name)}</span>
        <span class="mt">${posChip(p.pos)} ${p.team} ${p.home ? 'vs' : '@'} ${p.opp}</span>
        <span class="pt">${f1(proj(p))}</span><span class="rg">${f1(quant(p, 'q10'))} – ${f1(quant(p, 'q90'))}</span></button>`).join('')}</div>`;
    const stats = `<div class="pstats">${B ? `<span data-tip="n=${B.all.n.toLocaleString()} · PPR · ${t('bRaw')} ${B.all.raw.mae.toFixed(2)} · ${t('bNaive')} ${B.all.naive.mae.toFixed(2)}"><b>${B.all.final.mae.toFixed(2)}</b>${t('kFinal', B.all.cons.mae.toFixed(2))}</span><span><b>${B.weeks_won.final_beats_cons}/${B.weeks_won.n}</b>${t('kWeeks', B.weeks_won.n)}</span>` : `<span data-tip="${hd.seasons.join(' · ')} · n=${hd.n.toLocaleString()} · PPR"><b>${hd.mae.toFixed(2)}</b>${t('kMae')} · ${t('kNaive', hd.naive_mae.toFixed(2))}</span>`}<span><b>${H.players.length}</b>${t('kPlayers')}</span><span><b>${m.sims.toLocaleString()}</b>${t('kSims')}</span><span><b>${t('wkN', m.data_through_week)}</b>${t('kData')}</span></div>`;
    const body = shown.map((p, i) => {
      const e = envOf(p), dv = dvp(p), pr = proj(p);
      const vs = dv ? `<span data-tip="${esc(t('vsTip', p.opp, p.pos, sg(dv.over), dv.n, ord(dv.rank)))}">${dv.rank}<span class="dim">/32</span></span>` : '<span class="dim">–</span>';
      return `<tr data-pid="${p.id}" class="${i < 3 && S.sort === 'proj' && !S.q ? 'top3' : ''}" style="--i:${Math.min(i, 14)}">
        <td class="rk">${i + 1}</td>
        <td class="who">${who(p, `${p.team} ${p.home ? 'vs' : '@'} ${p.opp}`)}</td>
        <td class="proj n"><b>${f1(pr)}</b></td>
        <td class="n ec">${edgeChip(p)}</td>
        <td class="rcell">${ruler(p, max)}<div class="rnum"><span>${f1(quant(p, 'q10'))}</span>${(() => { const w = win3(p); return w ? `<em class="${S.sort === 'sure' ? 'on' : ''}" data-tip="${esc(t('w3Tip', f1(w.lo), f1(w.hi), pct(w.p)))}">${f1(w.lo)}–${f1(w.hi)} · ${pct(w.p)}</em>` : ''; })()}<span>${f1(quant(p, 'q90'))}</span></div></td>
        <td class="n hide-s ${e > 0.25 ? 'up' : e < -0.25 ? 'dn' : 'dim'}" data-tip="${esc(t('envTip'))}">${e == null ? '–' : sg(e)}</td>
        <td class="n hide-s">${vs}</td>
        <td class="dim hide-s">${lineOf(p)}</td></tr>`;
    }).join('');
    app.innerHTML = `
      ${pageHero(t('boardT', m.week), t('boardP', m.sims.toLocaleString()) + stats, spot)}
      ${(m.cons_bad || []).length ? `<div class="banner"><b>${t('consT')}</b><span>${m.cons_bad.map((x) => t('consB', x.team, x.ypr == null ? '–' : x.ypr.toFixed(1), x.ypc == null ? '–' : x.ypc.toFixed(1))).join(' ')}</span></div>` : ''}
      ${m.injury_stale ? `<div class="banner"><b>${t('stale')}</b><span>${t('staleB', m.injury_report_week, m.week)}</span></div>` : m.injury_source === 'espn' ? `<div class="banner"><b>${t('stale')}</b><span>${t('espnB', (m.injury_as_of || '').replace('T', ' ').replace('Z', ''))}</span></div>` : ''}
      ${B && !S.q && !S.game ? `<section class="card"><h3>${t('callsT')}<small>${t(H.calls ? 'callsS2' : 'callsS')}</small></h3>${callsBlock(H.players.filter((p) => S.pos === 'ALL' || S.pos === 'FLEX' ? ['QB', 'RB', 'WR', 'TE'].includes(p.pos) : p.pos === S.pos))}</section>` : ''}
      <div class="slate" id="slate" data-keep="slate">${H.games.map((g) => gameTile(g, S.game === g.id)).join('')}</div>
      <section class="card">
        <div class="bar">
          <label class="field" style="flex:1 1 220px"><span>${t('search')}</span><input id="q" type="search" value="${esc(S.q)}" autocomplete="off"></label>
          <div class="field"><span>${t('pos')}</span><div class="chips" id="posChips">${posBtns}</div></div>
          <label class="field"><span>${t('sortBy')}</span><select id="sortSel">${sorts}</select></label>
        </div>
        <div class="tablebox" data-keep="board"><table class="grid roomy"><thead><tr>
          <th>#</th><th>${t('player')}</th><th class="n">${t('proj')} · ${FMT[S.fmt]}</th><th class="n" data-tip="${esc(t('callsS'))}">${t('edgeH')}</th><th>${t('range')}${rulerAxis(max)}</th>
          <th class="n hide-s">${t('env')}</th><th class="n hide-s">${t('vsPos')}</th><th class="hide-s">${t('line')}</th></tr></thead>
          <tbody>${body || `<tr class="static"><td colspan="8" style="padding:30px;text-align:center" class="dim">${t('none')}</td></tr>`}</tbody></table></div>
        ${rows.length > shown.length ? `<div class="pad" style="text-align:center"><button type="button" class="btn alt" id="moreBtn">${t('more', Math.min(60, rows.length - shown.length))}</button></div>` : ''}
        ${S.sort === 'sure' ? `<div class="pad note" style="border-top:1px solid var(--line-2)">${t('sureNote')}</div>` : ''}
        <div class="legend"><span><i class="lg-band"></i>${t('lgBand')}</span><span><i class="lg-core"></i>${t('lgCore')}</span><span><i class="lg-med"></i>${t('lgMed')}</span><span><i class="lg-mean"></i>${t('lgMean')}</span><span><i class="lg-w3"></i>${t('lgW3')}</span></div>
      </section>`;
  }

  /* ================================================================== independence layer
     Everything below compares Hashmark with the outside consensus and turns the export into a written report. */
  Object.assign(L.zh, {
    l8: '对标与融合', l8p: '每周把独立模型和行业共识(Rotowire,经 Sleeper 发布)放在同一批球员上对比。最终数字 = 共识 + {0} ×(独立模型 − 共识),分歧最多计 ±{1} 分;权重只用更早的周学出来。',
    sEdge: 'Hashmark 看高', sEdgeLo: 'Hashmark 看低', edgeH: '对共识', edgeTip: '独立模型 {0} · 行业共识 {1} · 最终 {2}\n独立模型减共识 = {3}',
    kFinal: '最终误差 · 行业共识 {0}', kWeeks: '周战胜共识(共 {0} 周)',
    callsT: '本周独立判断', callsS: '独立模型与行业共识分歧最大的球员。历史上同等分歧时实际结果偏向哪边,见"模型与回测"',
    callUp: 'Hashmark 看高', callDn: 'Hashmark 看低', callRow: '独立 {0} · 共识 {1}', noCons: '共识没有给出预测',
    drv_market: '盘口环境', drv_defense: '对手防守', drv_tilt: '对位', drv_weather: '天气', drv_absences: '队友缺阵', drv_role: '近期角色', drvLead: '主因:{0}',
    fTac: '战术层(第 9 层)', l9: '战术进入数字', l9p: '十个战术因素(闪击应对、箱内人数、冲球路线、假跑真传、屏风、传球深度、节奏、门线、比赛剧本、冲传倾斜)先按结构算出"照字面该加减多少分",再由历史残差学出每个因素的权重(方向必须符合战术逻辑,否则归零;权重不超过字面值的 {0} 倍)。每个位置再乘一个"置信度旋钮"= 该位置历史上这层修正确实有效的超额概率,没被数据证明的位置权重为 0。',
    txT: '对手布置推演', txS: '拖动假设,{0} 全队预测即时重算', txBlitz: '闪击率', txLight: '轻箱(≤6 人)', txBox8: '堆箱(≥8 人)', txScript: '比赛剧本', txExp: '按盘口', txLead: '领先控场', txTrail: '落后追分',
    txEff: '按 {0} 本季自己的分项数据推演:传球每次 {1} · 冲球每次 {2} · 冲球次数 {3} · 传球次数 {4}。这是"如果布置变成这样"的字面推演,不经过权重折算。', txBase: '模型预计 {0}',
    tcT: '战术修正明细', tcS: '结构读数 × 学到的权重 × 位置置信度', tcF: '战术因素', tcV: '结构读数', tcW: '权重', tcC: '字面修正', tcSum: '字面合计 {0} 分 × {1} 位置置信度 {2} = 实际计入 <b>{3}</b> 分。',
    tcOff: '{0} 位置的战术修正在历史回测里没有证明有效({1} 个样本,t = {2}),所以置信度为 0,数字不动;上面的结构读数只作参考。', tcOn: '{0} 位置历史回测:修正前 MAE {1} → 修正后 {2}({3} 个样本,t = {4})。',
    tf_blitz: '闪击应对', tf_box: '箱内人数', tf_runshift: '冲传倾斜', tf_lane: '冲球路线', tf_pa: '假跑真传', tf_screen: '屏风短传', tf_depth: '传球深度', tf_pace: '节奏', tf_gl: '门线倾向', tf_script: '比赛剧本',
    tlT: '第 9 层 · 战术进入数字的审计', tlS: '每个位置的置信度旋钮,只用更早的周算', tlPos: '位置', tlN: '样本', tlB: '修正前 MAE', tlA: '修正后 MAE', tlTt: 't 值', tlW: '置信度', tlCoef: '当前各因素权重(0 = 方向不符合逻辑或无信号,被剔除)',
    tlNote: '诚实结论:目前有正向证据的位置:{3};回测里没有改善、置信度为 0 的位置:{4}。全部因素都在机制里,但只有被证明的部分会动数字,而且证据越弱动得越少;每天更新时置信度会随新数据自动变化。实际生效样本 {0} 个:MAE {1} → {2}。',
    fLab: '因素层(第 10 层)', l10: '因素实验室', l10p: '把所有赛前可知的因素(含 NFL 追踪数据和 PFR 进阶数据)逐周检验:每个因素只有在此前的周里与预测误差的周相关性 t 值达到 {0} 才被放行,每个位置最多 {1} 个,方向必须与历史一致;再乘位置置信度。其余因素只展示、不动数字。',
    flT: '因素实验室 · 什么最重要', flS: '{0} 个因素 × 4 个位置,全部逐周样本外检验', flF1: '全部因素一起堆进去,反而更差', flF1p: '把所有因素同时交给一个回归:MAE {0},而简单融合是 {1}。说明绝大多数公开信息已经在预测里了,多加变量主要是加噪音。',
    flF2: '哪种分歧值得信', flF2p: '把"我和共识的分歧"拆成三块,历史学出的可信度:出手量分歧 {0} · 效率分歧 {1} · 达阵分歧 {2}。我在"谁拿多少球"上不如共识,在"每次机会值多少、谁更容易达阵"上有真信息。',
    flF3: '经过检验才放行的因素', flF3p: '逐周筛选后实际动过数字的 {0} 个样本:MAE {1} → {2}。全样本 {3} → {4}。', flF2n: '(三权重版 RMSE {0} 对 {1} 更好、MAE {2} 对 {3} 略差,证据不一致,暂未替换主融合。)',
    flG: '拿掉一组因素,误差变多少', flGS: '正值 = 这组因素有用;在"全部堆入"模型里逐组剔除', flGn: 't = {0}',
    flTb: '因素榜', flTbS: '周相关系数(IC)的均值与 t 值;|t| ≥ 2 才算可靠', flMa: '对实际得分', flMr: '对我们的预测误差(尚未利用)', flC1: '因素', flC2: '类别', flC3: 'IC(对得分)', flC4: 'IC(对误差)', flC5: 't 值', flC6: '覆盖',
    flLive: '本周放行', flDial: '{0} 置信度 {1}', flNone: '本周该位置没有因素达到放行标准',
    fsT: '本周关键因素', fsS: '该位置历史上最能解释预测误差的因素,以及这名球员的读数', fsZ: '读数(σ)', fsD: '历史方向', fsC: '计入', fsUp: '读数越高越利好', fsDn: '读数越高越利空', fsSum: '因素层字面 {0} 分 × {1} 置信度 {2} = 计入 <b>{3}</b> 分。', fsWatch: '观察中',
    gr_gap: '分歧结构', gr_role: '角色机会', gr_form: '近期状态', gr_market: '盘口', gr_weather: '天气', gr_matchup: '对位', gr_health: '健康', gr_tracking: '追踪数据 NGS', gr_trench: '线上对抗 PFR', gr_tactics: '战术',
    fx_g_vol: '出手量分歧(我 − 共识)', fx_g_eff: '效率分歧', fx_g_td: '达阵分歧', fx_snp_trend: '上场比例走势', fx_tsh_trend: '目标份额走势', fx_csh_trend: '冲球份额走势', fx_rz_role: '红区角色', fx_deep_role: '深传角色', fx_snap_lvl: '上场比例', fx_vac_t: '队友缺阵腾出的目标', fx_vac_c: '队友缺阵腾出的冲球',
    fx_last1: '上一场 − 本周预测', fx_last3: '近 3 场 − 本周预测', fx_sd5: '近 5 场波动', fx_max5: '近 5 场最高 − 预测', fx_td_luck: '达阵运气(实际 − 预期)', fx_yd_luck: '码数超预期',
    fx_implied: '球队隐含得分', fx_spread: '让分', fx_total: '大小分', fx_home: '主场', fx_indoor: '室内', fx_wx_wind: '风速', fx_wx_cold: '低温',
    fx_F_pos: '对手给该位置的目标量', fx_M_pos: '对手对该位置的码数放行', fx_tilt: '对位倾斜', fx_def_cov: '对手覆盖每目标让码', fx_def_mtk: '对手漏擒抱率', fx_p_play: '出场概率', fx_f_q: '存疑标签', fx_missed: '刚缺阵复出', fx_new_team: '新球队',
    fx_ngs_avg_separation: '接球分离度', fx_ngs_avg_cushion: '防守让位距离', fx_ngs_avg_yac_above_expectation: '接球后码数超预期', fx_ngs_avg_intended_air_yards: '平均目标深度', fx_ngs_rush_yards_over_expected_per_att: '每次冲球超预期码', fx_ngs_efficiency: '冲球绕路程度', fx_ngs_percent_attempts_gte_eight_defenders: '面对堆箱比例', fx_ngs_avg_time_to_throw: '出手时间', fx_ngs_completion_percentage_above_expectation: '传球成功率超预期', fx_ngs_aggressiveness: '强行出手率', fx_ngs_avg_air_yards_to_sticks: '传球深度相对首攻线', fx_ngs_avg_time_to_los: '到达开球线时间',
    fx_qb_completion_percentage_above_expectation: '四分卫成功率超预期', fx_qb_avg_time_to_throw: '四分卫出手时间', fx_qb_aggressiveness: '四分卫强行出手率', fx_qb_bad: '四分卫坏球率',
    fx_ol_ybc: '进攻线:接触前码', fx_def_ybc: '对手:接触前让码', fx_def_yac: '对手:接触后让码', fx_ol_press: '进攻线被施压率', fx_def_press: '对手施压率', fx_pfr_ybc_a: '个人接触前码', fx_pfr_yac_a: '个人接触后码', fx_pfr_bt_a: '破擒抱率', fx_drop: '掉球率',
    rpT: '本赛季成绩单', rpS: '{0} 赛季第 {1}–{2} 周,{3} 个球员周,全部是赛前发布的数字对赛后结果', rpGoal: '90% 目标', rpHit: '达标', rpMiss: '未达', rpCeil: '已到上限',
    rpA: '90% 区间命中率', rpAp: '赛前给出的 90% 区间,赛后真的包住结果的比例。区间平均宽 {0} 分;每周的宽度只用更早的周校准。',
    rpB: '大差距起坐判断', rpBp: '同位置两人预测差 ≥ {0} 分时,预测高的那个实际也更高的比例({1} 对)。全部配对 {2};差 ≥ {3} 分即达 80%。', rpBn: '样本内没有任何差距档位达到 90%,最高是差 ≥ {0} 分时的 {1}。',
    rpC: '首发不踩雷', rpCp: '我排进首发名额的球员,赛后没有跌出两倍名额之外的比例。完全命中首发名额 {0},落在 1.5 倍名额内 {1}。',
    rpD: '分数误差在 ±5 分内', rpDp: '理论上限 {0}:即使完全知道每个球员的真实分布,也只能做到这个数。平均误差 {1} 分(共识 {2}),90% 的预测误差在 ±{3} 分以内。',
    rpV: '结论', rpVp: '按"区间包住结果"算,准确率 {0},达到 90%。按"分数差几分以内"算,±5 分内是 {1},而上限就是 {2} —— 单场橄榄球的随机性决定了没有任何模型能把这个数做到 90%;要 90% 就得把范围放宽到 ±{3} 分。按"起坐谁更高"算,整体 {4},差距越大越准。',
    rpPair: '起坐判断准确率,按预测差距', rpPairS: '差距 ≥ 该分数的所有配对;竖线 = 90%', rpGap: '差 ≥ {0}', rpShare: '占全部配对 {0}',
    rpPos: '分位置', rpPn: '样本', rpP5: '±5 内', rpP10: '±10 内', rpP90: '90% 区间命中', rpPw: '区间宽', rpPp: '起坐', rpPs: '首发命中', rpWk: '逐周', rpWc: '共识 MAE', rpW90: '90% 区间',
    r90: '90% 区间 {0} – {1} 分(本赛季同类区间实际命中 {2})',
    anT: '误差解剖', anS: '不看平均:每一分误差从哪来、在哪类球员身上、谁可预测', anA: '±3 分命中率', anAp: '把发布的"期望值"换成"最可能得分"(模拟里最密的 6 分区间的中心),±3 命中从 {0} 升到 <b>{1}</b>,这个口径的上限是 {2}。代价:它平均比期望值低 {3} 分,不能用来排阵容。',
    anB: '误差的最大来源:达阵', anBp: '达阵占误差方差的 {0}。假如达阵数事先已知,平均误差会从 {1} 降到 {2},±3 命中升到 {3}。达阵是单场最随机的事件。',
    anC: '可改进的部分:份额', anCp: '出手量误差占 {0},其中"球队总量"只占 {1},"个人份额变了"占 {2}(平均 {3} 分)。效率占 {4}。',
    anD: '模型说有把握的球员', anDp: '把握最高的 10%({0} 个,平均预测 {1} 分):模型说 ±3 概率 {2},实际 <b>{3}</b>。把握说多少就中多少,但高把握基本是低分球员。',
    anSrc: '每个位置的误差来源(占误差方差的比例)', anL1: '球队总量', anL2: '个人份额', anL3: '效率', anL4: '达阵', anL5: '其他',
    anBk: '按预测分数档', anBkS: '同一个"平均误差"在不同档位是完全不同的事', anK1: '预测档', anK2: '中位误差', anK3: '偏差', anK4: '高估 >3', anK5: '低估 >3', anK6: '90% 误差内',
    anH: '误差分布(每 1 分一档)', anHS: '深色 = 3 分以内', anCf: '把握度校准', anCfS: '按模型自报的 ±3 概率分五组', anC1: '组', anC2: '平均预测', anC3: '模型说', anC4: '实际',
    anM: '本赛季最大的 14 次失误', anMS: '每次失误拆成四块(分)', anM1: '预测', anM2: '实际', anM3: '机会(实际/预测)', anM4: '主因', cz_vol: '出手量', cz_eff: '效率', cz_td: '达阵', cz_oth: '其他',
    anSp: '逐个球员(本赛季 ≥ 6 场,共 {0} 人):平均误差 ≤ 3 分的只有 {1},≤ 4 分 {2},≤ 5 分 {3},≥ 7 分 {4}。中位球员 {5} 分。',
    mlT: '最可能得分', mlV: '{0}–{1} 分', mlP: '落在此区间的概率 {0}', mlN: '期望值 ±3 内的概率 {0}',
    trT: '本赛季我对他的预测记录', trS: '{0} 场 · 平均误差 {1} · ±3 内 {2} · ±5 内 {3}', trBias: '平均偏差 {0}(正 = 我低估了他)', trW: '第 {0} 周:实际 − 预测 = {1}',
    fCons: '共识校准',
    vT: '结论', vTier1: '必上', vTier2: '稳定首发', vTier3: '可首发', vTier4: '看对位', vTier5: '板凳', vRank: '{0} 第 {1} 名 / {2}',
    finT: '位置排名概率', finS: '{0} 次模拟里,他在同位置的名次', finTop: '前 {0}', finMed: '名次中位数 {0}',
    thrT: '达到某分数的概率', thrBust: '低于 {0} 分', thrS: '来自模拟分布,包含不上场的情况',
    cmpT: '三方对照', cmpS: '独立模型 · 行业共识 · 最终', cRaw: '独立模型', cCons: '行业共识', cFin: '最终', cGap: '分歧',
    cPts: 'Fantasy 分', cTg: '目标', cRec: '接球', cRcy: '接球码', cRctd: '接球达阵', cRa: '冲球次数', cRy: '冲球码', cRtd: '冲球达阵', cPa: '传球次数', cPy: '传球码', cPtd: '传球达阵', cInt2: '被抄截',
    cFrom: '分歧来自:{0}', cPartRec: '接球数 {0}', cPartRcy: '接球码数 {0}', cPartRctd: '接球达阵 {0}', cPartRy: '冲球码数 {0}', cPartRtd: '冲球达阵 {0}', cPartPy: '传球码数 {0}', cPartPtd: '传球达阵 {0}', cPartInt: '抄截 {0}',
    cAudit: '历史核对:独立模型比共识{0} {1}{2} 分的情况出现过 {3} 次,实际得分平均比共识 {4} 分,超过共识的比例 {5}(无分歧时的基准 {6})。',
    cAuditHi: '高', cAuditLo: '低', cAuditFlat: '两边基本一致(差距不到 1 分)。这种情况历史上出现 {0} 次,实际平均比共识 {1} 分。',
    cOut: '共识把他记为 0 分(通常意味着被判定不上场)。最终数字因此被压到 {0}。',
    scT: '球探报告', scS: '逐条由数据生成,每条都带数字',
    sRoleUp: '角色在上升:目标份额近期 {0},赛季长期 {1}(本周估计 {2})。', sRoleDn: '角色在下滑:目标份额近期 {0},长期 {1}(本周估计 {2})。', sRoleFlat: '角色稳定:目标份额近期 {0} / 长期 {1},本周估计 {2}。',
    sCarUp: '冲球份额上升:近期 {0},长期 {1}(本周 {2})。', sCarDn: '冲球份额下降:近期 {0},长期 {1}(本周 {2})。', sCarFlat: '冲球份额稳定在 {0} 左右(本周 {1})。',
    sVac: '队友缺阵把他的{0}份额从 {1} 抬到 {2}。', sVacDn: '队友回归 / 角色调整使{0}份额从 {1} 降到 {2}。', sT: '目标', sC: '冲球',
    sSnapUp: '上场比例近期 {0},高于长期的 {1}。', sSnapDn: '上场比例近期只有 {0},低于长期的 {1} —— 机会在减少。', sSnap: '上场比例稳定在 {0}。',
    sRz: '红区每场 {0} 次机会(端区目标 {1}、门线冲球 {2})—— {3}。', sRzHi: '达阵来源充足', sRzMid: '达阵机会中等', sRzLo: '达阵主要靠长码,波动更大',
    sDepth: '{0} 的目标集中在{1}({2}),{3} 在这一区相对预期 {4}。', sSide: '他最常出现在{0}({1}),{2} 这一侧 {3}。',
    sFunnel: '{0} 把 {1} 的目标比例放到联盟平均的 {2};同位置失分第 {3} 多(每场比预期 {4} 分)。',
    sPassD: '{0} 传球防守:每次目标码数相对预期 {1}(联盟第 {2}),{3}。', sRunD: '{0} 冲球防守:每次冲球码数相对预期 {1}(联盟第 {2}),阻截率 {3}。',
    sSoft: '偏软', sTough: '偏硬', sAvg: '中等',
    sQbP: '{0} 压迫率 {1}(第 {2}),闪击率 {3}(第 {4});擒杀率相对预期 {5}。', sQbBlitz: '面对闪击时他的每次传球 EPA 比平时 {0}。',
    sScript: '盘口给 {0} {1} 分(联盟平均约 {2}),{3};预计传球比例 {4}、进攻 {5} 档。', sFav: '让 {0} 分的热门,领先时冲球会增加', sDog: '受让 {0} 分,落后时传球会增加', sEven: '接近五五开',
    sWx: '天气:{0}°F、风 {1} mph{2} —— 每次目标码数 {3}。', sIndoor: '室内比赛,天气不构成影响。',
    sSkill: '个人效率:{0}相对预期 {1}(已按样本量收缩)。', sSkT: '每次目标码数', sSkC: '每次冲球码数',
    sVolHi: '波动大:10–90% 区间宽 {0} 分,是预测值的 {1} 倍 —— 适合搏上限。', sVolLo: '波动小:10–90% 区间宽 {0} 分,是预测值的 {1} 倍 —— 适合保下限。', sVolMid: '波动中等:10–90% 区间 {0}–{1}。',
    sInj: '伤病:{0}{1},出场概率 {2}。预测已按这个概率折算。', sForm: '近 {0} 场平均 {1},赛季平均 {2}。', sFormHot: '近期明显高于赛季水平', sFormCold: '近期明显低于赛季水平', sFormEven: '与赛季水平一致',
    sEdgeUp: '独立模型比行业共识高 {0} 分。{1}', sEdgeDn: '独立模型比行业共识低 {0} 分。{1}', sEdgeEq: '独立模型与行业共识基本一致({0})。',
    sQbRun: '冲球贡献:预计 {0} 码、{1} 次达阵,占他预测分的 {2}。', sAdot: '平均目标深度 {0} 码 —— {1}。', sAdotDeep: '深传型,上限高但接球率低', sAdotShort: '短传型,接球数稳定', sAdotMid: '中距离为主',
    uvuT: '{0} 进攻 vs {1} 防守', uvuS: '两边同一项指标对在一起。条越往右,进攻方优势越大', uOff: '进攻', uDef: '防守', uRank: '第 {0}',
    u_ypt: '每次目标码数', u_epa_pass: '传球 EPA', u_ypc: '每次冲球码数', u_epa_rush: '冲球 EPA', u_press: '压迫率', u_sack: '擒杀率', u_int: '抄截率', u_rz: '红区达阵率', u_stuff: '冲球被阻截率', u_pts: '场均得分',
    idT: '进攻习惯', id_plays: '每场档数', id_proe: '超预期传球率', id_pa: '假跑真传', id_motion: '开球前移动', id_shotgun: '散弹枪', id_nohuddle: '不聚商', id_screen: '掩护短传', id_qbrun: '四分卫冲球',
    idD: '防守习惯', id_blitz: '闪击率', id_pressure: '压迫率', id_box8: '8 人堆箱', id_boxl: '轻箱', id_deep: '被深传比例', id_dadot: '被传平均深度',
    muCalls: '这场比赛的分歧球员',
    bT: '对标行业共识', bS: '同一批球员、同一周,谁更准。范围 {0} 第 {1} 周 – {2} 第 {3} 周,共 {4} 个球员周',
    bFinal: 'Hashmark 最终', bCons: '行业共识', bRaw: '独立模型', bNaive: '朴素基线', bVs: '最终 vs 共识', bRmse: 'RMSE 最终 / 共识', bR: '相关 最终 / 共识',
    bWkT: '逐周:共识误差 − Hashmark 误差', bWkS: '柱子向上 = 这一周 Hashmark 更准。{0} 周里赢了 {1} 周', bWkTip: '{0} 第 {1} 周 · n={2}\nHashmark {3}\n共识 {4}',
    eT: '分歧核对', eS: '独立模型和共识不一致时,真实结果偏向谁', eGap: '独立 − 共识', eAvg: '平均分歧', eAct: '实际 − 共识', eBeat: '实际超过共识', eCloser: '独立模型更接近',
    eNote: '读法:如果独立模型没有信息,"实际 − 共识"应该在每一行都接近 0。它随分歧同向变化(斜率 {0}),说明独立模型掌握了共识没有的信息 —— 这就是融合的依据,也是本站与其他网站的区别所在。',
    kdT: '踢球手与防守组', kdS: '这两项独立模型直接胜过共识,不做融合',
    rcT: '分歧记录', rcS: '{0} 赛季所有分歧 ≥ 3 分的判断,逐条对答案', rcWho: '谁更接近', rcH: 'Hashmark', rcC: '共识', rcSum: '{0} 条 · 独立模型更接近 {1} 条 · 独立模型平均误差 {2} · 共识 {3} · 最终 {4}',
    hon5: '<b>关于"精确"。</b>单周 fantasy 得分里大部分是无法预测的波动:一次达阵就是 6 分。行业共识在这批球员上的平均误差是 {0},Hashmark 最终是 {1},独立模型单独是 {2}。差距不大,但它是真实的、在样本外、{3} 周里赢了 {4} 周。任何声称误差远低于这个量级的网站,都没有把自己的数字放出来对答案。',
    hon6: '<b>关于公平。</b>共识的存档值是开球前最后一次更新,已经知道当天的不出场名单;Hashmark 的历史预测只用到周五的伤病报告。把不上场的球员剔除后比较,这一点对共识略有利,我们没有为此调整。',
  });
  Object.assign(L.en, {
    l8: 'Benchmark and blend', l8p: 'Each week the independent model is scored against the industry consensus (Rotowire, as served by Sleeper) on identical players. Final = consensus + {0} × (model − consensus), with the gap capped at ±{1}; the weight is learned from earlier weeks only.',
    sEdge: 'Hashmark higher', sEdgeLo: 'Hashmark lower', edgeH: 'Vs consensus', edgeTip: 'Independent model {0} · consensus {1} · final {2}\nModel minus consensus = {3}',
    kFinal: 'Final error · consensus {0}', kWeeks: 'weeks ahead of consensus (of {0})',
    callsT: 'Independent calls this week', callsS: 'Largest gaps between the independent model and the consensus. What happened historically at gaps like these is on the Model page',
    callUp: 'Hashmark higher', callDn: 'Hashmark lower', callRow: 'model {0} · consensus {1}', noCons: 'No consensus projection',
    drv_market: 'market', drv_defense: 'opposing defense', drv_tilt: 'matchup', drv_weather: 'weather', drv_absences: 'absences', drv_role: 'recent role', drvLead: 'Driver: {0}',
    fTac: 'Tactics (layer 9)', l9: 'Tactics in the number', l9p: 'Ten tactical factors (blitz response, box count, run lanes, play action, screens, pass depth, pace, goal line, game script, run/pass tilt) are first turned into a face-value point change, then history learns a weight for each (sign must match the football logic or it is dropped; never above {0}× face value). Each position then gets a confidence dial = the excess probability that the correction has really helped that position; unproven positions get zero.',
    txT: 'Opponent deployment what-if', txS: 'Drag the assumption; every {0} projection recomputes', txBlitz: 'Blitz rate', txLight: 'Light box (≤6)', txBox8: 'Stacked box (≥8)', txScript: 'Game script', txExp: 'Per the line', txLead: 'Leading', txTrail: 'Trailing',
    txEff: 'From {0}\'s own splits this season: yards per dropback {1} · yards per carry {2} · carries {3} · dropbacks {4}. A face-value what-if, not weight-adjusted.', txBase: 'model expects {0}',
    tcT: 'Tactical correction detail', tcS: 'structural reading × learned weight × position confidence', tcF: 'Factor', tcV: 'Structural', tcW: 'Weight', tcC: 'Face value', tcSum: 'Face-value total {0} pts × {1} confidence {2} = <b>{3}</b> pts applied.',
    tcOff: 'The tactical correction has not proven itself for {0} in the back-test ({1} samples, t = {2}), so its confidence is 0 and the number is untouched; the structural readings above are for reference.', tcOn: '{0} back-test: MAE {1} before → {2} after ({3} samples, t = {4}).',
    tf_blitz: 'Blitz response', tf_box: 'Box count', tf_runshift: 'Run/pass tilt', tf_lane: 'Run lanes', tf_pa: 'Play action', tf_screen: 'Screens', tf_depth: 'Pass depth', tf_pace: 'Pace', tf_gl: 'Goal line', tf_script: 'Game script',
    tlT: 'Layer 9 · audit of tactics in the number', tlS: 'confidence dial per position, from earlier weeks only', tlPos: 'Position', tlN: 'Samples', tlB: 'MAE before', tlA: 'MAE after', tlTt: 't', tlW: 'Confidence', tlCoef: 'Current factor weights (0 = wrong-signed or no signal, dropped)',
    tlNote: 'Honest reading: positions with positive evidence so far: {3}; positions where the back-test did not improve (confidence 0): {4}. Every factor is in the mechanism, but only the proven part moves the number, and weaker evidence moves it less; the dials update with each daily refresh. Applied sample {0}: MAE {1} → {2}.',
    fLab: 'Factor layer (10)', l10: 'Factor lab', l10p: 'Every pre-game factor (including NFL tracking data and PFR charting) is tested week by week: a factor is admitted only if the t-stat of its weekly correlation with the projection error over earlier weeks reaches {0}, at most {1} per position, sign must match history; then scaled by the position confidence dial. Everything else is shown but does not move the number.',
    flT: 'Factor lab · what matters most', flS: '{0} factors × 4 positions, all tested out of sample', flF1: 'Throwing everything in makes it worse', flF1p: 'One regression on all factors at once: MAE {0} versus {1} for the simple blend. Nearly all public information is already in the projection; more variables mostly add noise.',
    flF2: 'Which disagreement to trust', flF2p: 'Splitting the gap to consensus three ways, history assigns trust: volume gap {0} · efficiency gap {1} · touchdown gap {2}. The model is worse than consensus at who gets the ball, and adds real information on what each chance is worth and who scores.',
    flF3: 'Factors that earned their way in', flF3p: 'On the {0} rows the screened factors actually moved: MAE {1} → {2}. Full sample {3} → {4}.', flF2n: '(The three-weight version has better RMSE {0} vs {1} but slightly worse MAE {2} vs {3}; evidence is mixed, so it has not replaced the main blend.)',
    flG: 'Remove one group: how much worse?', flGS: 'positive = the group helps; ablation inside the everything-at-once model', flGn: 't = {0}',
    flTb: 'Factor table', flTbS: 'mean weekly information coefficient (IC) and its t-stat; |t| ≥ 2 is reliable', flMa: 'vs actual points', flMr: 'vs our projection error (unused)', flC1: 'Factor', flC2: 'Group', flC3: 'IC (points)', flC4: 'IC (error)', flC5: 't', flC6: 'Cover',
    flLive: 'Admitted this week', flDial: '{0} confidence {1}', flNone: 'No factor meets the bar for this position this week',
    fsT: 'Key factors this week', fsS: 'the factors that best explained past projection errors at this position, and this player\'s readings', fsZ: 'Reading (σ)', fsD: 'History says', fsC: 'Applied', fsUp: 'higher is better', fsDn: 'higher is worse', fsSum: 'Face value {0} pts × {1} confidence {2} = <b>{3}</b> pts applied.', fsWatch: 'watching',
    gr_gap: 'Gap structure', gr_role: 'Role', gr_form: 'Recent form', gr_market: 'Market', gr_weather: 'Weather', gr_matchup: 'Matchup', gr_health: 'Health', gr_tracking: 'Tracking (NGS)', gr_trench: 'Trenches (PFR)', gr_tactics: 'Tactics',
    fx_g_vol: 'Volume gap (model − consensus)', fx_g_eff: 'Efficiency gap', fx_g_td: 'Touchdown gap', fx_snp_trend: 'Snap share trend', fx_tsh_trend: 'Target share trend', fx_csh_trend: 'Carry share trend', fx_rz_role: 'Red-zone role', fx_deep_role: 'Deep role', fx_snap_lvl: 'Snap share', fx_vac_t: 'Vacated targets', fx_vac_c: 'Vacated carries',
    fx_last1: 'Last game − projection', fx_last3: 'Last 3 − projection', fx_sd5: 'Volatility (last 5)', fx_max5: 'Best of last 5 − projection', fx_td_luck: 'TD luck (actual − expected)', fx_yd_luck: 'Yards over expected',
    fx_implied: 'Implied team total', fx_spread: 'Spread', fx_total: 'Game total', fx_home: 'Home', fx_indoor: 'Indoors', fx_wx_wind: 'Wind', fx_wx_cold: 'Cold',
    fx_F_pos: 'Targets the defense funnels to the position', fx_M_pos: 'Yards the defense allows the position', fx_tilt: 'Matchup tilt', fx_def_cov: 'Defense yards per target in coverage', fx_def_mtk: 'Defense missed-tackle rate', fx_p_play: 'Chance to play', fx_f_q: 'Questionable tag', fx_missed: 'Back from absence', fx_new_team: 'New team',
    fx_ngs_avg_separation: 'Separation', fx_ngs_avg_cushion: 'Cushion', fx_ngs_avg_yac_above_expectation: 'YAC over expected', fx_ngs_avg_intended_air_yards: 'Target depth', fx_ngs_rush_yards_over_expected_per_att: 'Rush yards over expected / att', fx_ngs_efficiency: 'Rushing path inefficiency', fx_ngs_percent_attempts_gte_eight_defenders: 'Stacked-box rate faced', fx_ngs_avg_time_to_throw: 'Time to throw', fx_ngs_completion_percentage_above_expectation: 'CPOE', fx_ngs_aggressiveness: 'Aggressiveness', fx_ngs_avg_air_yards_to_sticks: 'Air yards to sticks', fx_ngs_avg_time_to_los: 'Time to line of scrimmage',
    fx_qb_completion_percentage_above_expectation: 'QB CPOE', fx_qb_avg_time_to_throw: 'QB time to throw', fx_qb_aggressiveness: 'QB aggressiveness', fx_qb_bad: 'QB bad-throw rate',
    fx_ol_ybc: 'O-line: yards before contact', fx_def_ybc: 'Defense: yards before contact allowed', fx_def_yac: 'Defense: yards after contact allowed', fx_ol_press: 'Pressure rate allowed', fx_def_press: 'Defense pressure rate', fx_pfr_ybc_a: 'Own yards before contact', fx_pfr_yac_a: 'Own yards after contact', fx_pfr_bt_a: 'Broken-tackle rate', fx_drop: 'Drop rate',
    rpT: 'Season report card', rpS: '{0} season, weeks {1}–{2}, {3} player-weeks; every number was published before kickoff', rpGoal: '90% target', rpHit: 'met', rpMiss: 'not met', rpCeil: 'at the ceiling',
    rpA: '90% range hit rate', rpAp: 'How often the 90% range stated before the game contained the result. Average width {0} pts; each week\'s width is calibrated on earlier weeks only.',
    rpB: 'Big-gap start/sit calls', rpBp: 'When two players at a position are projected ≥ {0} pts apart, how often the higher one scored more ({1} pairs). All pairs {2}; a gap ≥ {3} reaches 80%.', rpBn: 'No gap threshold in the sample reaches 90%; the best is {1} at a gap ≥ {0}.',
    rpC: 'Starters who did not bust', rpCp: 'Share of players ranked inside the starting slots who did not finish outside twice that many. Exact starter hit {0}, within 1.5× slots {1}.',
    rpD: 'Within ±5 points', rpDp: 'Noise ceiling {0}: even knowing every player\'s true distribution you could not beat this. Mean error {1} pts (consensus {2}); 90% of projections land within ±{3}.',
    rpV: 'Verdict', rpVp: 'Measured as "the range contained the result", accuracy is {0}: 90% reached. Measured as "within N points", ±5 is {1} and the ceiling is {2}; single-game football randomness means no model can take that to 90%, which needs ±{3} points. Measured as "who scores more", it is {4} overall and rises with the gap.',
    rpPair: 'Start/sit accuracy by projected gap', rpPairS: 'all pairs with a gap ≥ the value; the line marks 90%', rpGap: 'gap ≥ {0}', rpShare: '{0} of all pairs',
    rpPos: 'By position', rpPn: 'n', rpP5: 'within ±5', rpP10: 'within ±10', rpP90: '90% range hit', rpPw: 'width', rpPp: 'start/sit', rpPs: 'starter hit', rpWk: 'By week', rpWc: 'Consensus MAE', rpW90: '90% range',
    r90: '90% range {0} – {1} pts (this season such ranges contained {2} of results)',
    anT: 'Error anatomy', anS: 'No averages: where every point of error comes from, on which players, and who is predictable', anA: 'Within ±3 points', anAp: 'Replacing the published expected value with the most-likely score (centre of the densest 6-point window in the simulation) lifts the ±3 hit rate from {0} to <b>{1}</b>; the ceiling for that definition is {2}. The price: it sits {3} pts below the expected value on average and must not be used to set lineups.',
    anB: 'Largest source: touchdowns', anBp: 'Touchdowns are {0} of error variance. If touchdown counts were known in advance, mean error would fall from {1} to {2} and the ±3 hit rate would rise to {3}. Touchdowns are the most random event in a single game.',
    anC: 'The improvable part: share', anCp: 'Volume error is {0}; only {1} is the team running more or fewer plays, {2} is the player\'s own share moving ({3} pts on average). Efficiency is {4}.',
    anD: 'When the model is confident', anDp: 'Most confident 10% ({0} rows, average projection {1}): the model said {2} for ±3 and got <b>{3}</b>. Confidence is honest, but high confidence is mostly low-scoring players.',
    anSrc: 'Sources of error by position (share of error variance)', anL1: 'Team volume', anL2: 'Own share', anL3: 'Efficiency', anL4: 'Touchdowns', anL5: 'Other',
    anBk: 'By projection level', anBkS: 'the same average error means different things at different levels', anK1: 'Projected', anK2: 'Median error', anK3: 'Bias', anK4: 'Over by >3', anK5: 'Under by >3', anK6: '90% within',
    anH: 'Error distribution (1-point bins)', anHS: 'dark = within 3', anCf: 'Confidence calibration', anCfS: 'five groups by the model\'s own ±3 probability', anC1: 'Group', anC2: 'Avg projection', anC3: 'Model said', anC4: 'Actual',
    anM: 'The 14 biggest misses this season', anMS: 'each miss split four ways (points)', anM1: 'Proj', anM2: 'Actual', anM3: 'Chances (actual / projected)', anM4: 'Main cause', cz_vol: 'Volume', cz_eff: 'Efficiency', cz_td: 'Touchdowns', cz_oth: 'Other',
    anSp: 'Player by player (≥ 6 games this season, {0} players): mean error ≤ 3 for only {1}, ≤ 4 for {2}, ≤ 5 for {3}, ≥ 7 for {4}. The median player: {5}.',
    mlT: 'Most likely score', mlV: '{0}–{1} pts', mlP: 'probability of landing in it {0}', mlN: 'probability within ±3 of the expected value {0}',
    trT: 'My record on him this season', trS: '{0} games · mean error {1} · within ±3 {2} · within ±5 {3}', trBias: 'mean bias {0} (positive = I was too low)', trW: 'Week {0}: actual − projection = {1}',
    fCons: 'Consensus pull',
    vT: 'Verdict', vTier1: 'Must start', vTier2: 'Solid starter', vTier3: 'Startable', vTier4: 'Matchup play', vTier5: 'Bench', vRank: '{0}{1} of {2}',
    finT: 'Positional finish odds', finS: 'Where he ranks at his position across {0} simulations', finTop: 'Top {0}', finMed: 'Median rank {0}',
    thrT: 'Chance of reaching a score', thrBust: 'Under {0}', thrS: 'From the simulated distribution, including not playing',
    cmpT: 'Three-way comparison', cmpS: 'Independent model · consensus · final', cRaw: 'Model', cCons: 'Consensus', cFin: 'Final', cGap: 'Gap',
    cPts: 'Fantasy points', cTg: 'Targets', cRec: 'Receptions', cRcy: 'Rec yards', cRctd: 'Rec TD', cRa: 'Carries', cRy: 'Rush yards', cRtd: 'Rush TD', cPa: 'Pass att', cPy: 'Pass yards', cPtd: 'Pass TD', cInt2: 'INT',
    cFrom: 'The gap comes from: {0}', cPartRec: 'receptions {0}', cPartRcy: 'receiving yards {0}', cPartRctd: 'receiving TDs {0}', cPartRy: 'rushing yards {0}', cPartRtd: 'rushing TDs {0}', cPartPy: 'passing yards {0}', cPartPtd: 'passing TDs {0}', cPartInt: 'interceptions {0}',
    cAudit: 'Audit: the model was {1}{2} points {0} than consensus {3} times before. Actual scores averaged {4} vs consensus and beat it {5} of the time (baseline with no gap: {6}).',
    cAuditHi: 'higher', cAuditLo: 'lower', cAuditFlat: 'Both sides agree (gap under 1 point). That happened {0} times; actual scores averaged {1} vs consensus.',
    cOut: 'Consensus has him at zero, which usually means he is not expected to play. The final number is pulled down to {0}.',
    scT: 'Scouting report', scS: 'Generated line by line from the data; every line carries its number',
    sRoleUp: 'Role is growing: target share {0} recently vs {1} long-run (this week {2}).', sRoleDn: 'Role is shrinking: target share {0} recently vs {1} long-run (this week {2}).', sRoleFlat: 'Stable role: target share {0} recent / {1} long-run, {2} this week.',
    sCarUp: 'Carry share rising: {0} recently vs {1} long-run ({2} this week).', sCarDn: 'Carry share falling: {0} recently vs {1} long-run ({2} this week).', sCarFlat: 'Carry share steady near {0} ({1} this week).',
    sVac: 'Absences lift his {0} share from {1} to {2}.', sVacDn: 'Returning teammates / role change cut his {0} share from {1} to {2}.', sT: 'target', sC: 'carry',
    sSnapUp: 'Snap rate {0} recently, above his long-run {1}.', sSnapDn: 'Snap rate only {0} recently, below his long-run {1}: fewer chances.', sSnap: 'Snap rate steady at {0}.',
    sRz: '{0} red-zone chances a game (end-zone targets {1}, goal-line carries {2}): {3}.', sRzHi: 'plenty of touchdown equity', sRzMid: 'average touchdown equity', sRzLo: 'touchdowns have to come from distance, so more variance',
    sDepth: '{0} gets most of his targets {1} ({2}); {3} allows {4} vs expectation there.', sSide: 'He lines up most on the {0} ({1}); {2} is {3} on that side.',
    sFunnel: '{0} sends {2} of league-average target share to {1}; {3} most points allowed to the position ({4} per game vs expectation).',
    sPassD: '{0} pass defense: yards per target {1} vs expectation (rank {2}), {3}.', sRunD: '{0} run defense: yards per carry {1} vs expectation (rank {2}), stuff rate {3}.',
    sSoft: 'soft', sTough: 'tough', sAvg: 'average',
    sQbP: '{0} pressure rate {1} (rank {2}), blitz rate {3} (rank {4}); sack rate {5} vs expectation.', sQbBlitz: 'Against the blitz his EPA per dropback moves {0}.',
    sScript: 'The market gives {0} {1} points (league average about {2}); {3}. Expected pass rate {4} on {5} plays.', sFav: 'favoured by {0}, so more runs when ahead', sDog: 'getting {0}, so more passing when behind', sEven: 'close to a pick',
    sWx: 'Weather: {0}°F, wind {1} mph{2}: yards per target {3}.', sIndoor: 'Indoors; weather is not a factor.',
    sSkill: 'Personal efficiency: {0} {1} vs expectation (shrunk for sample size).', sSkT: 'yards per target', sSkC: 'yards per carry',
    sVolHi: 'Volatile: the 10–90% band is {0} points wide, {1}× the projection. A ceiling play.', sVolLo: 'Steady: the 10–90% band is {0} points wide, {1}× the projection. A floor play.', sVolMid: 'Average volatility: 10–90% band {0}–{1}.',
    sInj: 'Injury: {0}{1}, {2} to play. The projection is already weighted by that chance.', sForm: 'Last {0} games averaged {1}; season average {2}.', sFormHot: 'running well above his season level', sFormCold: 'running well below his season level', sFormEven: 'in line with his season level',
    sEdgeUp: 'The independent model is {0} above consensus. {1}', sEdgeDn: 'The independent model is {0} below consensus. {1}', sEdgeEq: 'The independent model and consensus agree ({0}).',
    sQbRun: 'Rushing: {0} yards and {1} TD expected, {2} of his projection.', sAdot: 'Average target depth {0} yards: {1}.', sAdotDeep: 'a downfield role, high ceiling and low catch rate', sAdotShort: 'a short-area role, steady catches', sAdotMid: 'mostly intermediate',
    uvuT: '{0} offense vs {1} defense', uvuS: 'The same metric from both sides. The further right the bar, the bigger the edge for the offense', uOff: 'Offense', uDef: 'Defense', uRank: '#{0}',
    u_ypt: 'Yards per target', u_epa_pass: 'Pass EPA', u_ypc: 'Yards per carry', u_epa_rush: 'Rush EPA', u_press: 'Pressure rate', u_sack: 'Sack rate', u_int: 'INT rate', u_rz: 'Red-zone TD rate', u_stuff: 'Run stuff rate', u_pts: 'Points per game',
    idT: 'Offensive habits', id_plays: 'Plays / game', id_proe: 'Pass rate over expected', id_pa: 'Play action', id_motion: 'Pre-snap motion', id_shotgun: 'Shotgun', id_nohuddle: 'No huddle', id_screen: 'Screens', id_qbrun: 'QB runs',
    idD: 'Defensive habits', id_blitz: 'Blitz rate', id_pressure: 'Pressure rate', id_box8: '8-man boxes', id_boxl: 'Light boxes', id_deep: 'Deep targets faced', id_dadot: 'Target depth faced',
    muCalls: 'Disagreements in this game',
    bT: 'Benchmarked against the consensus', bS: 'Same players, same weeks. {0} week {1} to {2} week {3}, {4} player-weeks',
    bFinal: 'Hashmark final', bCons: 'Consensus', bRaw: 'Independent model', bNaive: 'Naive baseline', bVs: 'Final vs consensus', bRmse: 'RMSE final / cons', bR: 'r final / cons',
    bWkT: 'By week: consensus error − Hashmark error', bWkS: 'A bar above the line is a week Hashmark was closer. Ahead in {1} of {0} weeks', bWkTip: '{0} week {1} · n={2}\nHashmark {3}\nConsensus {4}',
    eT: 'Disagreement audit', eS: 'When the independent model and the consensus differ, where does the real score land', eGap: 'Model − consensus', eAvg: 'Mean gap', eAct: 'Actual − consensus', eBeat: 'Actual beat consensus', eCloser: 'Model closer',
    eNote: 'How to read it: if the independent model carried no information, "actual − consensus" would sit near zero in every row. It moves with the gap (slope {0}), so the model knows something the consensus does not. That is the basis for the blend, and it is what separates this site from the others.',
    kdT: 'Kickers and defenses', kdS: 'The independent model beats the consensus outright here, so nothing is blended',
    rcT: 'Receipts', rcS: 'Every {0} call where the gap was 3+ points, scored against the result', rcWho: 'Closer', rcH: 'Hashmark', rcC: 'Consensus', rcSum: '{0} calls · model closer on {1} · model error {2} · consensus {3} · final {4}',
    hon5: '<b>On precision.</b> Most of a single week\'s fantasy score is noise: one touchdown is six points. On these player-weeks the consensus misses by {0} on average, Hashmark final by {1}, the independent model alone by {2}. The margin is small, but it is real, out of sample, and it held in {4} of {3} weeks. A site that claims far less error than this has not published its numbers next to the results.',
    hon6: '<b>On fairness.</b> The archived consensus is its last update before kickoff, so it already knew that day\'s inactive list; Hashmark\'s historical projections only saw the Friday injury report. Comparing only players who played tilts things slightly toward the consensus, and we did not adjust for it.',
  });
  const B = H.bench || null;
  const rawGap = (p) => (p.cons && p.raw ? p.raw[S.fmt] - p.cons[S.fmt] : null);
  const edgeBin = (d) => (B && B.edge ? B.edge.find((b) => d >= b.lo && d < b.hi) : null);
  const flatBin = () => (B && B.edge ? B.edge.find((b) => b.lo === -1) : null);
  function edgeChip(p) {
    const d = rawGap(p);
    if (d == null) return '<span class="dim">–</span>';
    const cls = d >= 1 ? 'up' : d <= -1 ? 'dn' : 'flat';
    return `<span class="edge ${cls}" data-tip="${esc(t('edgeTip', f1(p.raw[S.fmt]), f1(p.cons[S.fmt]), f1(p.proj[S.fmt]), sg(d)))}">${sg(d)}</span>`;
  }
  function driver(p, d) {
    if (!p.why) return '';
    const s = Math.sign(d), items = ['market', 'defense', 'tilt', 'weather', 'absences'].map((k) => [k, p.why[k] * s]);
    if (p.use && p.pos !== 'QB') { const k = p.pos === 'RB' ? 'csh' : 'tsh'; items.push(['role', (p.use[k + '_s'] - p.use[k + '_l']) * 40 * s]); }
    items.sort((a, b) => b[1] - a[1]);
    return items[0][1] > 0.3 ? t('drvLead', t('drv_' + items[0][0])) : '';
  }
  function callsBlock(pool, n = 4) {
    const cvm = !!H.calls, cv = (p) => p.calls && p.calls.cv;
    let up, dn;
    if (cvm) {                                  /* conviction order: the same list as the Our calls page */
      const c = pool.filter(cv);
      up = c.filter((p) => cv(p).side > 0).sort((a, b) => cv(b).s - cv(a).s).slice(0, n); dn = c.filter((p) => cv(p).side < 0).sort((a, b) => cv(a).s - cv(b).s).slice(0, n);
    } else {
      const c = pool.filter((p) => rawGap(p) != null && Math.max(p.raw[S.fmt], p.cons[S.fmt]) >= 6 && p.cons[S.fmt] > 0.5 && p.p_play >= 0.8);
      up = c.slice().sort((a, b) => rawGap(b) - rawGap(a)).filter((p) => rawGap(p) >= 1).slice(0, n); dn = c.slice().sort((a, b) => rawGap(a) - rawGap(b)).filter((p) => rawGap(p) <= -1).slice(0, n);
    }
    if (!up.length && !dn.length) return '';
    const chip = (p) => (cvm ? `<span class="edge ${cv(p).side > 0 ? 'up' : 'dn'}" data-tip="${esc(t('cvChipTip', sg(cv(p).s, 2), cv(p).r, cv(p).n, f1(cv(p).p), f1(p.cons ? p.cons.ppr : null)))}">${sg(cv(p).s, 2)}</span>` : edgeChip(p));
    const sub = (p) => (cvm ? t('cvRow2', f1(cv(p).p), f1(p.cons ? p.cons.ppr : null)) : t('callRow', f1(p.raw[S.fmt]), f1(p.cons[S.fmt])));
    const row = (p) => `<button type="button" class="call" data-pid="${p.id}">${avatar(p, 44)}<span class="cn"><b>${esc(p.name)}</b><span class="dim">${p.pos} · ${p.team} ${p.home ? 'vs' : '@'} ${p.opp} · ${sub(p)}</span><span class="dim">${driver(p, cvm ? cv(p).side : rawGap(p))}</span></span>${chip(p)}<span class="cf">${f1(proj(p))}</span></button>`;
    const col = (lab, cls, arr) => `<div class="callcol"><div class="callh ${cls}">${lab}</div>${arr.map(row).join('') || `<div class="pad dim">–</div>`}</div>`;
    return `<div class="calls">${col('▲ ' + t('callUp'), 'up', up)}${col('▼ ' + t('callDn'), 'dn', dn)}</div>`;
  }
  /* ---- positional finish odds from index-aligned draws ---- */
  const RANKS = new Map();
  function finishOdds(p) {
    const key = S.fmt + '|' + JSON.stringify(S.wx) + JSON.stringify(S.tx) + '|' + p.pos;
    if (!RANKS.has(key)) {
      if (RANKS.size > 12) RANKS.clear();
      const ps = H.players.filter((x) => x.pos === p.pos), D = ps.map((x) => draws(x)), n = D[0] ? D[0].length : 0, R = ps.map(() => new Array(n));
      for (let i = 0; i < n; i++) {
        const o = ps.map((_, j) => j).sort((a, b) => (D[b][i] == null ? -1 : D[b][i]) - (D[a][i] == null ? -1 : D[a][i]));
        o.forEach((j, r) => { R[j][i] = r + 1; });
      }
      RANKS.set(key, new Map(ps.map((x, j) => [x.id, R[j]])));
    }
    return RANKS.get(key).get(p.id) || [];
  }
  const TIERS = { QB: [3, 6, 12], RB: [6, 12, 24], WR: [6, 12, 24, 36], TE: [3, 6, 12], K: [3, 6, 12], DST: [3, 6, 12] };
  const STARTERS = { QB: 12, RB: 24, WR: 30, TE: 12, K: 12, DST: 12 };
  function verdict(p) {
    const same = H.players.filter((x) => x.pos === p.pos).sort((a, b) => proj(b) - proj(a)), rk = same.findIndex((x) => x.id === p.id) + 1, n = STARTERS[p.pos];
    const r = finishOdds(p), pStart = r.length ? r.filter((x) => x <= n).length / r.length : 0;
    const tier = rk <= n / 4 ? 1 : rk <= n * 0.6 ? 2 : rk <= n ? 3 : rk <= n * 1.5 ? 4 : 5;
    return { rk, n: same.length, tier, pStart, startN: n };
  }
  function r90line(p) { const q = p.q && p.q[S.fmt]; if (!q || q.hi90 == null) return ''; const bp = baseProj(p), k = bp > 0.3 ? proj(p) / bp : 1, cv = RPT && RPT.range ? ((RPT.range.pos[p.pos] || RPT.range).cov90) : null; return `<br><b>${t('r90', f1(q.lo90 * k), f1(q.hi90 * k), cv == null ? '–' : pct(cv, 1))}</b>`; }
  function oddsCard(p, dr) {
    const r = finishOdds(p); if (!r.length) return '';
    const med = qtile(r, 0.5), bars = TIERS[p.pos].map((k) => { const v = r.filter((x) => x <= k).length / r.length; return `<div class="ob"><span>${t('finTop', k)}</span><div class="obt"><i style="width:${(v * 100).toFixed(1)}%"></i></div><b>${pct(v)}</b></div>`; }).join('');
    const pr = proj(p), step = p.pos === 'QB' ? [15, 20, 25, 30] : p.pos === 'K' || p.pos === 'DST' ? [5, 8, 12, 15] : [10, 15, 20, 25, 30], bustAt = p.pos === 'QB' ? 12 : p.pos === 'K' || p.pos === 'DST' ? 4 : 6;
    const share = (f) => dr.filter(f).length / dr.length;
    const thr = step.map((x) => { const v = share((d) => d != null && d >= x); return `<div class="ob"><span>≥ ${x}</span><div class="obt"><i style="width:${(v * 100).toFixed(1)}%"></i></div><b>${pct(v)}</b></div>`; }).join('');
    const bust = share((d) => d == null || d < bustAt);
    return `<div class="g2 tight"><section class="card"><h3>${t('finT')}<small>${t('finMed', Math.round(med))}</small></h3><div class="pad obs">${bars}<div class="note">${t('finS', r.length)}</div></div></section>
      <section class="card"><h3>${t('thrT')}</h3><div class="pad obs">${thr}<div class="ob bad"><span>${t('thrBust', bustAt)}</span><div class="obt"><i style="width:${(bust * 100).toFixed(1)}%"></i></div><b>${pct(bust)}</b></div><div class="note">${t('thrS')}${r90line(p)}</div></div></section></div>`;
  }
  function compareCard(p) {
    if (!p.cons || !p.raw || !p.raw.st) return '';
    const a = p.raw.st, c = p.cons.st, w = W(), d = rawGap(p);
    const rowsDef = p.pos === 'QB' ? [['cPa', 'pa', 1], ['cPy', 'py', 0], ['cPtd', 'ptd', 2], ['cInt2', 'int', 2], ['cRa', 'ra', 1], ['cRy', 'ry', 0], ['cRtd', 'rtd', 2]]
      : p.pos === 'RB' ? [['cRa', 'ra', 1], ['cRy', 'ry', 0], ['cRtd', 'rtd', 2], ['cTg', 'tg', 1], ['cRec', 'rec', 1], ['cRcy', 'rcy', 0], ['cRctd', 'rctd', 2]]
        : [['cTg', 'tg', 1], ['cRec', 'rec', 1], ['cRcy', 'rcy', 0], ['cRctd', 'rctd', 2], ['cRa', 'ra', 1], ['cRy', 'ry', 0]];
    const fm = (v, dg) => (v == null ? '–' : v.toFixed(dg));
    const out0 = p.cons[S.fmt] < 0.5;
    const body = rowsDef.filter(([, k]) => (a[k] || 0) + (c[k] || 0) > 0.05).map(([lab, k, dg]) => { const g = (a[k] || 0) - (c[k] || 0), big = Math.abs(g) > (dg === 0 ? 5 : dg === 1 ? 0.7 : 0.08); return `<tr><td>${t(lab)}</td><td>${fm(a[k], dg)}</td><td>${fm(c[k], dg)}</td><td class="${big ? (g > 0 ? 'up' : 'dn') : 'dim'}">${g > 0 ? '+' : g < 0 ? '−' : ''}${Math.abs(g).toFixed(dg)}</td></tr>`; }).join('');
    const parts = [['cPartRec', ((a.rec || 0) - (c.rec || 0)) * w], ['cPartRcy', ((a.rcy || 0) - (c.rcy || 0)) / 10], ['cPartRctd', ((a.rctd || 0) - (c.rctd || 0)) * 6], ['cPartRy', ((a.ry || 0) - (c.ry || 0)) / 10], ['cPartRtd', ((a.rtd || 0) - (c.rtd || 0)) * 6], ['cPartPy', ((a.py || 0) - (c.py || 0)) / 25], ['cPartPtd', ((a.ptd || 0) - (c.ptd || 0)) * 4], ['cPartInt', -((a.int || 0) - (c.int || 0)) * 2]]
      .filter((x) => Math.abs(x[1]) >= 0.25).sort((x, y) => Math.abs(y[1]) - Math.abs(x[1])).slice(0, 3).map(([k, v]) => t(k, sg(v))).join(S.lang === 'zh' ? '、' : ', ');
    let audit = '';
    if (out0) audit = t('cOut', f1(p.proj[S.fmt]));
    else { const b = edgeBin(p.raw.ppr - p.cons.ppr), fl = flatBin(); if (b && fl) audit = b.lo === -1 ? t('cAuditFlat', b.n.toLocaleString(), sg(b.act_minus_cons, 2)) : t('cAudit', t(b.lo > 0 ? 'cAuditHi' : 'cAuditLo'), (() => { const lo = Math.min(Math.abs(b.lo), Math.abs(b.hi)), hi = Math.max(Math.abs(b.lo), Math.abs(b.hi)); return hi > 50 ? `${lo}+` : `${lo}–${hi}`; })(), '', b.n.toLocaleString(), `<b>${sg(b.act_minus_cons, 2)}</b>`, `<b>${pct(b.beat_cons)}</b>`, pct(fl.beat_cons)); }
    const mx = Math.max(p.raw[S.fmt], p.cons[S.fmt], p.proj[S.fmt], 1) * 1.12, x = (v) => (v / mx * 100).toFixed(1);
    return `<section class="card"><h3>${t('cmpT')}<small>${t('cmpS')}</small></h3>
      <div class="tri"><div class="trit"><i class="c" style="left:${x(p.cons[S.fmt])}%"></i><i class="r" style="left:${x(p.raw[S.fmt])}%"></i><i class="f" style="left:${x(p.proj[S.fmt])}%"></i><span class="span" style="left:${x(Math.min(p.raw[S.fmt], p.cons[S.fmt]))}%;width:${(Math.abs(p.raw[S.fmt] - p.cons[S.fmt]) / mx * 100).toFixed(1)}%"></span></div>
        <div class="tril"><span><i class="r"></i>${t('cRaw')} <b>${f1(p.raw[S.fmt])}</b></span><span><i class="c"></i>${t('cCons')} <b>${f1(p.cons[S.fmt])}</b></span><span><i class="f"></i>${t('cFin')} <b>${f1(p.proj[S.fmt])}</b></span><span>${t('cGap')} ${edgeChip(p)}</span></div></div>
      <table class="mini"><tr><th></th><th>${t('cRaw')}</th><th>${t('cCons')}</th><th>${t('cGap')}</th></tr>${body}</table>
      <div class="pad note">${parts && !out0 ? t('cFrom', parts) + '<br>' : ''}${audit}${ecrLine(p)}${espnLine(p)}</div></section>`;
  }
  function scout(p, g, dr) {
    const out = [], add = (tone, txt) => out.push({ tone, txt }), u = p.use, Dt = H.teams[p.opp] || {}, D = Dt.def || {}, DR = Dt.def_rank || {}, sd = sideOf(p), zh = S.lang === 'zh';
    const pp = (v) => pct(v, 1), softWord = (rank) => (rank <= 10 ? t('sSoft') : rank >= 23 ? t('sTough') : t('sAvg')), toneOf = (rank) => (rank <= 10 ? 'p' : rank >= 23 ? 'm' : 'n');
    if (p.status) add('m', t('sInj', t({ Questionable: 'q', Doubtful: 'd', Out: 'o' }[p.status] || 'q'), p.injury ? ' · ' + esc(p.injury) : '', pct(p.p_play)));
    if (u && p.pos !== 'QB') {
      if (p.pos !== 'RB' || u.tsh > 0.05) { const dl = u.tsh_s - u.tsh_l; add(dl > 0.02 ? 'p' : dl < -0.02 ? 'm' : 'n', t(dl > 0.02 ? 'sRoleUp' : dl < -0.02 ? 'sRoleDn' : 'sRoleFlat', pp(u.tsh_s), pp(u.tsh_l), `<b>${pp(u.tsh)}</b>`)); }
      if (p.pos === 'RB') { const dl = u.csh_s - u.csh_l; if (Math.abs(dl) > 0.04) add(dl > 0 ? 'p' : 'm', t(dl > 0 ? 'sCarUp' : 'sCarDn', pp(u.csh_s), pp(u.csh_l), `<b>${pp(u.csh)}</b>`)); else add('n', t('sCarFlat', pp(u.csh_l), `<b>${pp(u.csh)}</b>`)); }
      const k = p.pos === 'RB' ? 'csh' : 'tsh', vac = u[k] - u[k + '_base'];
      if (Math.abs(vac) >= 0.015) add(vac > 0 ? 'p' : 'm', t(vac > 0 ? 'sVac' : 'sVacDn', t(p.pos === 'RB' ? 'sC' : 'sT'), pp(u[k + '_base']), pp(u[k])));
      if (u.snap_s != null && u.snap_l != null) { const ds = u.snap_s - u.snap_l; add(ds > 0.06 ? 'p' : ds < -0.06 ? 'm' : 'n', ds > 0.06 ? t('sSnapUp', pct(u.snap_s), pct(u.snap_l)) : ds < -0.06 ? t('sSnapDn', pct(u.snap_s), pct(u.snap_l)) : t('sSnap', pct(u.snap_s))); }
      const rz = (u.rz_tg_pg || 0) + (u.rz_car_pg || 0), hiT = p.pos === 'RB' ? 3 : 1.2, loT = p.pos === 'RB' ? 1.2 : 0.5;
      add(rz >= hiT ? 'p' : rz < loT ? 'm' : 'n', t('sRz', f1(rz), f2(u.ez_pg), f2(u.gl_pg), t(rz >= hiT ? 'sRzHi' : rz < loT ? 'sRzLo' : 'sRzMid')));
      if (p.pos !== 'RB' && u.adot) add('n', t('sAdot', f1(u.adot), t(u.adot >= 12 ? 'sAdotDeep' : u.adot <= 6.5 ? 'sAdotShort' : 'sAdotMid')));
      if (D.cell_bl != null && u.depth && u.tsh > 0.04) {
        const dk = ['bl', 'sh', 'md', 'dp'], dl = ['depthBL', 'depthSH', 'depthMD', 'depthDP'], i = u.depth.indexOf(Math.max(...u.depth)), a = D['cell_' + dk[i]];
        add(a > 0.04 ? 'p' : a < -0.04 ? 'm' : 'n', t('sDepth', esc(p.name), t(dl[i]), pct(u.depth[i]), p.opp, `<b>${sgp(Math.exp(a) - 1)}</b>`));
        const sk = ['left', 'middle', 'right'], j = u.side.indexOf(Math.max(...u.side)), b = D['cell_' + sk[j]];
        if (Math.abs(b) > 0.05) add(b > 0 ? 'p' : 'm', t('sSide', t(sk[j]), pct(u.side[j]), p.opp, `<b>${sgp(Math.exp(b) - 1)}</b>`));
      }
      const f = D['funnel_' + p.pos], dv = dvp(p);
      if (f != null && dv) add(f > 1.06 && dv.shrunk > 0 ? 'p' : f < 0.94 && dv.shrunk < 0 ? 'm' : 'n', t('sFunnel', p.opp, p.pos, `<b>${pct(f)}</b>`, ord(dv.rank), sg(dv.shrunk)));
      if (p.pos === 'RB' && D.adj_ypc != null) add(toneOf(DR.adj_ypc), t('sRunD', p.opp, `<b>${sgp(D.adj_ypc - 1, 1)}</b>`, DR.adj_ypc, pct(D.stuff)));
      if ((p.pos !== 'RB' || u.tsh > 0.1) && D.adj_ypt != null) add(toneOf(DR.adj_ypt), t('sPassD', p.opp, `<b>${sgp(D.adj_ypt - 1, 1)}</b>`, DR.adj_ypt, softWord(DR.adj_ypt)));
      const sk = p.pos === 'RB' ? u.sk_ypc : u.sk_ypt;
      if (sk != null && Math.abs(sk - 1) >= 0.02) add(sk > 1 ? 'p' : 'm', t('sSkill', t(p.pos === 'RB' ? 'sSkC' : 'sSkT'), `<b>${sgp(sk - 1)}</b>`));
    }
    if (p.pos === 'QB') {
      if (D.adj_ypt != null) add(toneOf(DR.adj_ypt), t('sPassD', p.opp, `<b>${sgp(D.adj_ypt - 1, 1)}</b>`, DR.adj_ypt, softWord(DR.adj_ypt)));
      if (D.pressure != null) add(DR.pressure <= 8 ? 'm' : DR.pressure >= 25 ? 'p' : 'n', t('sQbP', p.opp, pct(D.pressure), DR.pressure, pct(D.blitz), DR.blitz, sgp(D.adj_sack - 1)));
      if (sd && sd.qb_n >= 150 && Math.abs(sd.qb_blitz_delta) > 0.02) add(sd.qb_blitz_delta > 0 ? 'p' : 'm', t('sQbBlitz', sg(sd.qb_blitz_delta, 2)));
      const s = view(p).st, rp = s.ry / 10 + 6 * s.rtd;
      if (rp > 1) add(rp > 4 ? 'p' : 'n', t('sQbRun', f0(s.ry), f2(s.rtd), pct(rp / Math.max(proj(p), 1))));
    }
    if (g && sd && p.pos !== 'DST') {
      const i = g.away === p.team ? 0 : 1, spr = i === 1 ? g.spread_home : -g.spread_home, v = view2(g, i), lg = H.games.reduce((s0, x) => s0 + x.total, 0) / H.games.length / 2;
      add(sd.implied - lg > 2 ? 'p' : sd.implied - lg < -2 ? 'm' : 'n', t('sScript', p.team, `<b>${f1(sd.implied)}</b>`, f1(lg), spr >= 2.5 ? t('sFav', spr.toFixed(1)) : spr <= -2.5 ? t('sDog', Math.abs(spr).toFixed(1)) : t('sEven'), pct(v.pass_rate, 1), f1(v.plays)));
      const w = curWx(g);
      if (isIndoor(g)) add('n', t('sIndoor')); else { const m = wmult('ypt', w) - 1; add(m < -0.02 ? 'm' : 'n', t('sWx', f0(w.temp), f0(w.wind), w.precip ? (zh ? '、有降水' : ', wet') : '', `<b>${sgp(m, 1)}</b>`)); }
    }
    const a = quant(p, 'q10'), e = quant(p, 'q90'), pr = proj(p);
    if (a != null && pr > 2) { const wd = e - a, k = wd / pr, same = H.players.filter((x) => x.pos === p.pos && proj(x) >= 5 && x.q && x.q[S.fmt]).map((x) => (quant(x, 'q90') - quant(x, 'q10')) / proj(x)), med = same.length ? qtile(same, 0.5) : k;
      add('n', k > med * 1.15 ? t('sVolHi', f1(wd), k.toFixed(1)) : k < med * 0.87 ? t('sVolLo', f1(wd), k.toFixed(1)) : t('sVolMid', f1(a), f1(e))); }
    if (p.log && p.log.length >= 3 && p.avg) { const key = S.fmt === 'ppr' ? (r) => r.ppr : S.fmt === 'std' ? (r) => r.std : (r) => (r.ppr + r.std) / 2, l3 = p.log.slice(-3), m3 = l3.reduce((s0, r) => s0 + key(r), 0) / l3.length, df = m3 - p.avg[S.fmt];
      add(df > 3 ? 'p' : df < -3 ? 'm' : 'n', t('sForm', l3.length, `<b>${f1(m3)}</b>`, f1(p.avg[S.fmt])) + ' ' + (zh ? '' : '(') + t(df > 3 ? 'sFormHot' : df < -3 ? 'sFormCold' : 'sFormEven') + (zh ? '。' : ').')); }
    const d = rawGap(p);
    if (d != null && p.cons[S.fmt] >= 0.5) { const b = edgeBin(p.raw.ppr - p.cons.ppr), tail = b && b.lo !== -1 ? (zh ? `同等分歧历史上 ${b.n} 次,实际平均比共识 ${sg(b.act_minus_cons, 2)}。` : `At gaps like this (${b.n} cases) actual scores averaged ${sg(b.act_minus_cons, 2)} vs consensus.`) : '';
      add(Math.abs(d) < 1 ? 'n' : d > 0 ? 'p' : 'm', Math.abs(d) < 1 ? t('sEdgeEq', sg(d)) : t(d > 0 ? 'sEdgeUp' : 'sEdgeDn', `<b>${f1(Math.abs(d))}</b>`, [driver(p, d), tail].filter(Boolean).join(zh ? '。' : '. '))); }
    return out;
  }
  function verdictStrip(p) {
    const v = verdict(p), d = rawGap(p);
    return `<div class="verdict t${v.tier}"><div class="vt"><span>${t('vT')}</span><b>${t('vTier' + v.tier)}</b></div>
      <div class="vi"><span>${S.lang === 'zh' ? t('vRank', p.pos, v.rk, v.n) : `${p.pos}${v.rk} / ${v.n}`}</span><span>${t('finTop', v.startN)} <b>${pct(v.pStart)}</b></span>${d != null ? `<span>${t('edgeH')} ${edgeChip(p)}</span>` : ''}</div></div>`;
  }
  /* ---- unit vs unit ---- */
  function unitCard(g, i) {
    const o = g.sides[i], dTeam = g.sides[1 - i].team, O = (H.teams[o.team] || {}).off || {}, OR = (H.teams[o.team] || {}).off_rank || {}, D = (H.teams[dTeam] || {}).def || {}, DR = (H.teams[dTeam] || {}).def_rank || {};
    if (O.ypt == null || D.ypt == null) return '';
    /* [label, off key, def key, high value is good for the offense?, format] ; ranks: 1 = highest value on both sides */
    const M = [['u_pts', 'pts', 'pts', 1, f1], ['u_ypt', 'ypt', 'ypt', 1, f2], ['u_epa_pass', 'epa_pass', 'epa_pass', 1, (v) => sg(v, 2)], ['u_ypc', 'ypc', 'ypc', 1, f2], ['u_epa_rush', 'epa_rush', 'epa_rush', 1, (v) => sg(v, 2)],
      ['u_rz', 'rz_td', 'rz_td', 1, (v) => pct(v, 1)], ['u_press', 'press_allowed', 'pressure', 0, (v) => pct(v, 1)], ['u_sack', 'sack_rate', 'sack_rate', 0, (v) => pct(v, 1)], ['u_int', 'int_rate', 'int_rate', 0, (v) => pct(v, 1)], ['u_stuff', 'stuffed', 'stuff', 0, (v) => pct(v, 1)]];
    let sum = 0, cnt = 0;
    const rows = M.filter(([, ok, dk]) => O[ok] != null && D[dk] != null && OR[ok] != null && DR[dk] != null).map(([lab, ok, dk, hi, fm]) => {
      const og = hi ? (32 - OR[ok]) / 31 : (OR[ok] - 1) / 31, dg = hi ? (32 - DR[dk]) / 31 : (DR[dk] - 1) / 31, e = og + dg - 1; sum += e; cnt++;
      const w = Math.abs(e) * 50, rk = (r, good) => `<span class="rk ${good > 0.69 ? 'up' : good < 0.31 ? 'dn' : ''}">${t('uRank', r)}</span>`;
      return `<div class="uv" data-tip="${esc(t(lab))}\n${o.team} ${fm(O[ok])} · ${t('uRank', OR[ok])}/32\n${dTeam} ${fm(D[dk])} · ${t('uRank', DR[dk])}/32"><span class="ul">${t(lab)}</span><span class="uo"><b>${fm(O[ok])}</b>${rk(OR[ok], og)}</span>
        <div class="ut"><i class="${e < 0 ? 'neg' : ''}" style="${e < 0 ? `right:50%;width:${w.toFixed(1)}%` : `left:50%;width:${w.toFixed(1)}%`}"></i></div><span class="ud"><b>${fm(D[dk])}</b>${rk(DR[dk], dg)}</span></div>`;
    }).join('');
    const net = cnt ? sum / cnt : 0;
    const chip = (lab, v, r) => (v == null ? '' : `<span class="idc"><span>${t(lab)}</span><b>${v}</b>${r != null ? `<i>${t('uRank', r)}</i>` : ''}</span>`);
    const idO = [chip('id_plays', f1(O.plays), OR.plays), chip('id_proe', sgp(O.proe, 1), OR.proe), chip('id_pa', pct(O.pa_rate), OR.pa_rate), chip('id_motion', pct(O.motion), OR.motion), chip('id_shotgun', pct(O.shotgun), OR.shotgun), chip('id_nohuddle', pct(O.no_huddle, 1), OR.no_huddle), chip('id_screen', pct(O.screen, 1), OR.screen), chip('id_qbrun', pct(O.qb_run, 1), OR.qb_run)].join('');
    const idD = [chip('id_blitz', pct(D.blitz), DR.blitz), chip('id_pressure', pct(D.pressure), DR.pressure), chip('id_box8', pct(D.box8), DR.box8), chip('id_boxl', pct(D.box_light), DR.box_light), chip('id_deep', pct(D.deep_rate), DR.deep_rate), chip('id_dadot', f1(D.adot), DR.adot)].join('');
    return `<section class="card"><h3>${t('uvuT', o.team, dTeam)}<small class="${net > 0.08 ? 'up' : net < -0.08 ? 'dn' : ''}">${sg(net * 100, 0)}</small></h3>
      <div class="uvh"><span></span><span>${badge(o.team, 20)} ${t('uOff')}</span><span></span><span>${t('uDef')} ${badge(dTeam, 20)}</span></div><div class="uvs">${rows}</div>
      <div class="idh">${t('idT')} · ${o.team}</div><div class="ids">${idO}</div><div class="idh">${t('idD')} · ${dTeam}</div><div class="ids">${idD}</div></section>`;
  }
  /* ---- model page: the scoreboard ---- */
  function weekBars(rows) {
    const Wd = 640, Ht = 190, pl = 34, pr = 8, pt = 12, pb = 26, dv = rows.map((r) => r.cons - r.final), mx = Math.max(0.1, ...dv.map(Math.abs)) * 1.15;
    const bw = (Wd - pl - pr) / rows.length, y0 = pt + (Ht - pt - pb) / 2, sc = (Ht - pt - pb) / 2 / mx;
    let lastS = null, lab = '';
    const bars = rows.map((r, i) => { const v = dv[i], h = Math.abs(v) * sc, x = pl + i * bw + 1; if (r.season !== lastS) { lab += `<text x="${x}" y="${Ht - 8}">${r.season}</text><line class="gridl" x1="${x - 1}" x2="${x - 1}" y1="${pt}" y2="${Ht - pb}"/>`; lastS = r.season; }
      return `<rect x="${x.toFixed(1)}" y="${(v >= 0 ? y0 - h : y0).toFixed(1)}" width="${Math.max(bw - 2, 2).toFixed(1)}" height="${Math.max(h, 1).toFixed(1)}" rx="2" fill="${v >= 0 ? 'var(--good)' : 'var(--bad)'}" data-tip="${esc(t('bWkTip', r.season, r.week, r.n, r.final.toFixed(2), r.cons.toFixed(2)))}"/>`; }).join('');
    const tick = [mx / 1.15, 0, -mx / 1.15].map((v) => `<text x="${pl - 5}" y="${y0 - v * sc + 3}" text-anchor="end">${sg(v, 1)}</text>`).join('');
    return `<svg viewBox="0 0 ${Wd} ${Ht}" width="100%" role="img" aria-label="${t('bWkT')}"><line class="gridl" x1="${pl}" x2="${Wd - pr}" y1="${y0}" y2="${y0}" style="stroke:var(--ink);opacity:.5"/>${lab}${tick}${bars}</svg>`;
  }
  /* ---- season report card ---- */
  const RPT = H.report || null;
  function reportBlock() {
    const r = RPT; if (!r || !r.points) return '';
    const rg = r.range, dc = r.decision, ce = r.ceiling, ta = r.tier_all, pf = r.points.final, ph = r.points_h2h;
    const tile = (lab, val, ok, sub, txt) => `<div class="rpt ${ok === true ? 'ok' : ok === false ? 'no' : 'cl'}"><div class="rl">${lab}</div><div class="rv">${val}</div><div class="rs">${sub}</div><p>${txt}</p></div>`;
    const best = dc ? dc.cum.slice().sort((a, b) => b.acc - a.acc)[0] : null, c90 = dc && dc.thr90 != null ? dc.cum.find((c) => c.thr === dc.thr90) : null, big = c90 || best;
    const tiles = [
      rg ? tile(t('rpA'), pct(rg.cov90, 1), rg.cov90 >= 0.9, `${t('rpGoal')} · ${t(rg.cov90 >= 0.9 ? 'rpHit' : 'rpMiss')}`, t('rpAp', rg.width90.toFixed(1))) : '',
      dc ? tile(t('rpB'), pct(big.acc, 1), big.acc >= 0.9, `${t('rpGoal')} · ${t(big.acc >= 0.9 ? 'rpHit' : 'rpMiss')}`, t('rpBp', big.thr, big.n.toLocaleString(), pct(dc.acc, 1), dc.thr80 ?? '–') + (c90 ? '' : ' ' + t('rpBn', best.thr, pct(best.acc, 1)))) : '',
      ta ? tile(t('rpC'), pct(1 - ta.bust, 1), 1 - ta.bust >= 0.9, `${t('rpGoal')} · ${t(1 - ta.bust >= 0.9 ? 'rpHit' : 'rpMiss')}`, t('rpCp', pct(ta.hit, 1), pct(ta.hit15, 1))) : '',
      tile(t('rpD'), pct(pf.w5, 1), null, ce ? `${t('rpCeil')} ${pct(ce.w5, 1)}` : '', t('rpDp', ce ? pct(ce.w5, 1) : '–', pf.mae.toFixed(2), ph ? ph.cons.mae.toFixed(2) : '–', pf.r90.toFixed(1))),
    ].join('');
    const bars = dc ? dc.cum.filter((c) => c.thr <= 16).map((c) => `<div class="ob rpb" data-tip="${esc(t('rpGap', c.thr))}\n${pct(c.acc, 1)} · n=${c.n.toLocaleString()}\n${t('rpShare', pct(c.share, 1))}"><span>${t('rpGap', c.thr)}</span><div class="obt"><i style="width:${(c.acc * 100).toFixed(1)}%"></i><em style="left:90%"></em></div><b>${pct(c.acc, 1)}</b></div>`).join('') : '';
    const P = ['QB', 'RB', 'WR', 'TE'], posT = P.filter((k) => r.pos[k]).map((k) => { const a = r.pos[k], b = rg && rg.pos[k], c = dc && dc.pos[k], d = r.tier[k]; return `<tr class="static"><td>${posChip(k)}</td><td class="n dim">${a.n}</td><td class="n"><b>${a.mae.toFixed(2)}</b></td><td class="n">${pct(a.w5)}</td><td class="n">${pct(a.w10)}</td><td class="n ${b && b.cov90 >= 0.9 ? 'up' : ''}"><b>${b ? pct(b.cov90, 1) : '–'}</b></td><td class="n dim">${b ? b.width90.toFixed(1) : '–'}</td><td class="n">${c ? pct(c.acc, 1) : '–'}</td><td class="n">${d ? pct(d.hit) : '–'}</td></tr>`; }).join('');
    const cw = rg ? Object.fromEntries(rg.weekly.map((x) => [x.week, x.cov90])) : {};
    const wkT = r.weekly.map((w) => `<tr class="static"><td><b>${w.week}</b></td><td class="n dim">${w.n}</td><td class="n ${w.cons != null && w.mae < w.cons ? 'up' : ''}"><b>${w.mae.toFixed(2)}</b></td><td class="n dim">${w.cons == null ? '–' : w.cons.toFixed(2)}</td><td class="n">${pct(w.w5)}</td><td class="n">${w.r == null ? '–' : w.r.toFixed(2)}</td><td class="n">${cw[w.week] == null ? '–' : pct(cw[w.week])}</td></tr>`).join('');
    return `<section class="card rpc"><h3>${t('rpT')}<small>${t('rpS', r.season, r.weeks[0], r.weeks[1], r.n.toLocaleString())}</small></h3>
      <div class="rpts">${tiles}</div>
      <div class="pad note rpv"><b>${t('rpV')}:</b> ${t('rpVp', `<b>${rg ? pct(rg.cov90, 1) : '–'}</b>`, `<b>${pct(pf.w5, 1)}</b>`, ce ? pct(ce.w5, 1) : '–', `<b>${pf.r90.toFixed(1)}</b>`, dc ? pct(dc.acc, 1) : '–')}</div>
      <div class="g2 tight" style="border-top:1px solid var(--line-2)"><div><h4 class="subh">${t('rpPair')}<small>${t('rpPairS')}</small></h4><div class="pad obs">${bars}</div></div>
        <div><h4 class="subh">${t('rpPos')}</h4><div class="tablebox"><table class="grid"><thead><tr><th></th><th class="n">${t('rpPn')}</th><th class="n">MAE</th><th class="n">${t('rpP5')}</th><th class="n">${t('rpP10')}</th><th class="n">${t('rpP90')}</th><th class="n">${t('rpPw')}</th><th class="n">${t('rpPp')}</th><th class="n">${t('rpPs')}</th></tr></thead><tbody>${posT}</tbody></table></div>
        <h4 class="subh">${t('rpWk')}</h4><div class="tablebox" style="max-height:300px;overflow:auto"><table class="grid"><thead><tr><th>${S.lang === 'zh' ? '周' : 'Wk'}</th><th class="n">${t('rpPn')}</th><th class="n">MAE</th><th class="n">${t('rpWc')}</th><th class="n">${t('rpP5')}</th><th class="n">r</th><th class="n">${t('rpW90')}</th></tr></thead><tbody>${wkT}</tbody></table></div></div></div></section>`;
  }
  /* ---- error anatomy ---- */
  const SRC = [['team', 'anL1', '#2a6fdb'], ['share', 'anL2', '#12a37f'], ['eff', 'anL3', '#e39a00'], ['td', 'anL4', '#c8437f'], ['oth', 'anL5', '#8b9099']];
  function anatomyBlock() {
    const A = RPT && RPT.anatomy; if (!A || !A.source) return '';
    const L = A.likely, sa = A.source.all, cf = A.conf, sp = A.player_spread;
    const find = (h, p) => `<div class="fnd"><h4>${h}</h4><p>${p}</p></div>`;
    const fnds = [L ? find(t('anA'), t('anAp', pct(L.mean, 1), pct(L.mode, 1), pct(L.ceil_mode, 1), Math.abs(L.shift).toFixed(1))) : '',
      find(t('anB'), t('anBp', `<b>${pct(sa.td)}</b>`, sa.mae.toFixed(2), `<b>${sa.no_td.mae.toFixed(2)}</b>`, pct(sa.no_td.w3, 1))),
      A.floor && A.floor.all ? find(t('anCd'), t('anCdp', pct(sa.vol), pct(sa.team), pct(sa.share), `<b>${pct(Math.min(A.floor.all.parts.share.dice, 1))}</b>`, pct(Math.min(A.floor.all.parts.play.dice, 1)), pct(Math.min(A.floor.all.parts.score.dice, 1))))
        : find(t('anC'), t('anCp', pct(sa.vol), pct(sa.team), `<b>${pct(sa.share)}</b>`, sa.abs_share.toFixed(2), pct(sa.eff))),
      cf ? find(t('anD'), t('anDp', cf.top10.n, cf.top10.proj.toFixed(1), pct(cf.top10.said, 1), pct(cf.top10.got, 1))) : ''].join('');
    const stack = ['all', 'QB', 'RB', 'WR', 'TE'].filter((k) => A.source[k]).map((k) => { const v = A.source[k], tot = SRC.reduce((a, c) => a + Math.max(v[c[0]], 0), 0) || 1;
      return `<div class="stk"><span>${k === 'all' ? t('all') : posChip(k)}</span><div class="stb">${SRC.map(([key, lab, col]) => { const w = Math.max(v[key], 0) / tot * 100; return w < 0.5 ? '' : `<i style="width:calc(${w.toFixed(1)}% - 2px);background:${col}" data-tip="${esc(t(lab))} ${pct(v[key], 1)}\nn=${v.n}">${w >= 9 ? `<em>${Math.round(v[key] * 100)}</em>` : ''}</i>`; }).join('')}</div><b>${v.mae.toFixed(2)}</b></div>`; }).join('');
    const legend = `<div class="lgd">${SRC.map(([, lab, col]) => `<span><i style="background:${col}"></i>${t(lab)}</span>`).join('')}</div>`;
    const bk = A.buckets.map((b) => `<tr class="static"><td><b>${b.hi > 90 ? b.lo + '+' : b.lo + '–' + b.hi}</b></td><td class="n dim">${b.n}</td><td class="n">${b.mae.toFixed(2)}</td><td class="n">${b.med.toFixed(2)}</td><td class="n"><b>${pct(b.w3)}</b></td><td class="n ${b.bias > 0.3 ? 'up' : b.bias < -0.3 ? 'dn' : 'dim'}">${sg(b.bias, 2)}</td><td class="n">${pct(b.over)}</td><td class="n">${pct(b.under)}</td><td class="n dim">±${b.p90.toFixed(1)}</td></tr>`).join('');
    const hs = A.dist.share, hm = Math.max(...hs), hist = `<div class="hst">${hs.map((v, i) => `<i class="${i < 3 ? 'in' : ''}" style="height:${(v / hm * 100).toFixed(1)}%" data-tip="${i === 20 ? '20+' : i + '–' + (i + 1)}\n${pct(v, 1)}"></i>`).join('')}</div><div class="hsx"><span>0</span><span>5</span><span>10</span><span>15</span><span>20+</span></div>`;
    const cfT = cf ? cf.bins.map((b) => `<tr class="static"><td><b>${b.q}</b></td><td class="n dim">${b.n}</td><td class="n">${b.proj.toFixed(1)}</td><td class="n">${pct(b.said, 1)}</td><td class="n ${Math.abs(b.said - b.got) <= 0.03 ? 'up' : ''}"><b>${pct(b.got, 1)}</b></td></tr>`).join('') : '';
    const ms = A.misses.map((m) => { const cell = (v) => `<td class="n ${v > 2 ? 'up' : v < -2 ? 'dn' : 'dim'}">${sg(v, 1)}</td>`; return `<tr class="static" data-tip="${esc(m.name)}\n${t('anM3')}: ${m.opp} / ${m.opp_p.toFixed(1)}\n${t('cz_oth')} ${sg(m.oth, 1)}"><td class="n dim">${m.w}</td><td class="who"><span class="tmc"><b>${esc(m.name)}</b> <span class="dim">${m.pos}</span></span></td><td class="n">${m.proj.toFixed(1)}</td><td class="n"><b>${m.act.toFixed(1)}</b></td>${cell(m.vol)}${cell(m.eff)}${cell(m.td)}<td><span class="tag">${t('cz_' + m.cause)}${m.cause === 'td' ? ' ×' + m.tds : ''}</span></td></tr>`; }).join('');
    const cfP = cf && cf.pos ? Object.entries(cf.pos).map(([k, v]) => `<tr class="static"><td>${posChip(k)}</td><td class="n dim">${v.n}</td><td class="n dim">–</td><td class="n">${pct(v.said, 1)}</td><td class="n ${Math.abs(v.said - v.got) <= 0.03 ? 'up' : v.said - v.got > 0.05 ? 'dn' : ''}"><b>${pct(v.got, 1)}</b></td></tr>`).join('') : '';
    return `<section class="card lab"><h3>${t('anT')}<small>${t('anS')}</small></h3>
      <div class="fnds f4">${fnds}</div>${floorBlock(A)}
      <div class="g2 tight" style="border-top:1px solid var(--line-2)"><div><h4 class="subh">${t('anSrc')}<small>MAE</small></h4><div class="pad">${stack}${legend}</div>
        <h4 class="subh">${t('anH')}<small>${t('anHS')}</small></h4><div class="pad">${hist}</div>
        ${cf ? `<h4 class="subh">${t('anCf')}<small>${t('anCfS')}</small></h4><div class="tablebox"><table class="grid"><thead><tr><th>${t('anC1')}</th><th class="n">${t('rpPn')}</th><th class="n">${t('anC2')}</th><th class="n">${t('anC3')}</th><th class="n">${t('anC4')}</th></tr></thead><tbody>${cfT}${cfP}</tbody></table></div>${cf.pos && cf.pos.QB && cf.pos.QB.said - cf.pos.QB.got > 0.04 ? `<div class="pad note">${t('anCfQ', pct(cf.pos.QB.said, 1), pct(cf.pos.QB.got, 1))}</div>` : ''}` : ''}</div>
      <div><h4 class="subh">${t('anBk')}<small>${t('anBkS')}</small></h4><div class="tablebox"><table class="grid"><thead><tr><th>${t('anK1')}</th><th class="n">${t('rpPn')}</th><th class="n">MAE</th><th class="n">${t('anK2')}</th><th class="n">±3</th><th class="n">${t('anK3')}</th><th class="n">${t('anK4')}</th><th class="n">${t('anK5')}</th><th class="n">${t('anK6')}</th></tr></thead><tbody>${bk}</tbody></table></div>
        <h4 class="subh">${t('anM')}<small>${t('anMS')}</small></h4><div class="tablebox" style="max-height:420px;overflow:auto"><table class="grid"><thead><tr><th class="n">${S.lang === 'zh' ? '周' : 'Wk'}</th><th></th><th class="n">${t('anM1')}</th><th class="n">${t('anM2')}</th><th class="n">${t('cz_vol')}</th><th class="n">${t('cz_eff')}</th><th class="n">${t('cz_td')}</th><th>${t('anM4')}</th></tr></thead><tbody>${ms}</tbody></table></div></div></div>
      ${sp ? `<div class="pad note" style="border-top:1px solid var(--line-2)">${t('anSp', sp.n, `<b>${pct(sp.le3, 1)}</b>`, pct(sp.le4, 1), pct(sp.le5, 1), pct(sp.ge7, 1), sp.q[2].toFixed(2))}</div>` : ''}</section>`;
  }
  function likelyCard(p) {
    const q = p.q && p.q[S.fmt]; if (!q || q.ml == null) return '';
    const bp = baseProj(p), k = bp > 0.3 ? proj(p) / bp : 1, c = q.ml * k, tr = p.trk;
    let rec = '';
    if (tr) { const mx = Math.max(6, ...tr.e.map((x) => Math.abs(x[1]))); rec = `<div class="trk"><div class="trh"><b>${t('trT')}</b><span class="dim">${t('trS', tr.n, tr.mae.toFixed(2), pct(tr.w3), pct(tr.w5))} · ${t('trBias', sg(tr.bias, 2))}</span></div>
      <div class="trb">${tr.e.map(([w, e]) => `<div class="trc" data-tip="${esc(t('trW', w, sg(e, 1)))}"><div class="trt"><i class="${Math.abs(e) <= 3 ? 'in' : e > 0 ? 'up' : 'dn'}" style="height:${(Math.abs(e) / mx * 50).toFixed(1)}%;${e >= 0 ? 'bottom:50%' : 'top:50%'}"></i><u style="bottom:${(50 + 3 / mx * 50).toFixed(1)}%"></u><u style="bottom:${(50 - 3 / mx * 50).toFixed(1)}%"></u></div><span>${w}</span></div>`).join('')}</div></div>`; }
    return `<section class="card"><div class="mlc"><div><div class="rl">${t('mlT')}</div><div class="mlv">${t('mlV', f1(Math.max(c - 3, 0)), f1(c + 3))}</div></div><div class="mlp"><div class="ob"><span>${t('mlP', '')}</span><div class="obt"><i style="width:${(q.mlp * 100).toFixed(1)}%"></i></div><b>${pct(q.mlp)}</b></div><div class="ob"><span>${t('mlN', '')}</span><div class="obt"><i style="width:${(q.p3 * 100).toFixed(1)}%"></i></div><b>${pct(q.p3)}</b></div></div></div>${rec}</section>`;
  }
  Object.assign(L.zh, {
    sSure: '±3 把握度', w3Tip: '最可能区间 {0}–{1} 分 · 模拟中落在其中的概率 {2}', lgW3: '最可能的 6 分区间(下方数字 = 区间 · 落入概率)',
    fCrowd: '专家共识(第二外部意见)', ecrLine: '专家共识排名:{0} 第 {1} 名(专家间分歧 ±{2}),按名次移植 = {3} 分(PPR),计入 {4} 分。', ecrAt: '抓取于 {0}',
    ecrThin: '专家共识排名:{0} 第 {1} 名(专家间分歧 ±{2}),按名次移植 = {3} 分(PPR)。<b>本周暂不计入</b>:这一页目前等效只有约 {4} 位专家,而权重是在不少于 {5} 位的周五页面上学到的;页面成熟后的每日更新会自动计入。',
    ecrLate: '专家共识排名:{0} 第 {1} 名。这一页(抓取于 {2})无法证明早于他的比赛,按防泄漏规则不使用。', ecrNoC: '专家共识排名:{0} 第 {1} 名。行业共识没有给出他的预测,无法换算成分数,不计入。',
    sureNote: '按 ±3 把握度排序时,预测不足 5 分的球员排在后面:他们的把握度高,只是因为几乎不上场。',
    l8b: '之后再加第二个外部意见:FantasyPros 的专家共识排名,换算成分数后按位置单独加权;回测里只在 {0} 有效。', l8bThin: '本周的专家页还太薄,暂未计入。', l8bLive: '本周已计入。', l8bNone: '本周没有可用的专家页。',
    anCd: '份额误差大半是骰子', anCdp: '出手量误差占 {0}(球队总量 {1},个人份额 {2})。把份额误差拆开:其中 {3} 是"这一球传给谁"的纯随机;逐次效率 {4},达阵 {5}。上一版把份额说成主要可改进项,这个说法收回:可改进的只是剩下的一小块。',
    anCfQ: 'QB 的把握度偏高:模型说 {0},实际 {1}。按位置缩放分布宽度、按比例校准、保序回归三种修法在回测里都没有改善(见实验记录),所以不做修饰,如实公布。',
    dfT: '物理噪声底', dfS: '假设一个全知预测者:知道每名球员这场的真实份额、真实效率、真实达阵率,连球队实际传了多少球、跑了多少次都提前知道。他还剩多少误差?',
    dfA: '全知预测者的平均误差', dfAp: '只靠掷骰子就有这么多。我们与它相差 {0} 分,这是任何方法理论上最多还能挤出来的量;而且全知预测者白拿了"球队实际进攻次数",真实可挤的更少。',
    dfB: '全知预测者的 ±3 命中上限', dfBp: '这是他报最密区间时的命中率;报期望值时是 {0}(我们 {1})。±5 是 {2}(我们 {3})。"所有球员都落在 3 分以内"在物理上不存在。',
    dfC: '误差里骰子占的比例', dfCs: '按方差', dfCp: '全知预测者的均方根误差 {0},我们 {1}。剩下的部分还包含球队进攻次数的不确定,以及拦截、掉球,这些都没有算进骰子。', dfOurs: '我们',
    df_share: '个人份额', df_play: '逐次效率', df_score: '达阵', df_team: '球队总量', df_other: '其他(拦截、掉球、两分)',
    dfTip_share: '球队的每次传球 / 冲球有没有落到他头上:二项分布(球队实际总数, 份额)', dfTip_play: '他每次接球 / 冲球 / 传球打出多少:用真实比赛里"同一球员同一场"的逐次结果重抽', dfTip_score: '有没有达阵:二项分布(机会数, 达阵率)',
    dfTip_team: '球队比预期多打或少打了多少档:不计入骰子,全部算作可能改进', dfTip_other: '拦截、掉球、两分转换等:不计入骰子', dfNA: '未计',
    dfP: '逐项:实际误差里多少是骰子', dfPS: '均方根,单位:分', dfH1: '误差来源', dfH2: '我们的实际误差', dfH3: '骰子底', dfH4: '骰子占比(方差)', dfH5: '最多还能改进',
    dfNote: '算法:每个球员-周模拟 {0} 次。逐次结果的标准差(分 / 次):WR 每次目标 {1},RB 每次冲球 {2},QB 每次传球 {3}。达阵率先按位置校准到实际总数,三项相互独立。这是下界:比赛内的共同冲击(四分卫手感、伤退)都没有算进去。',
    dfQ: '按位置和预测档', dfQS: '我们 对 全知预测者', dfF: '骰子底', dfFb: '最密区间', dfSh: '骰子占比',
    cwT: '第二个外部意见 · 专家共识排名', cwS: 'FantasyPros 专家共识 · 存档 {0} 周 · 覆盖 {1} 的样本 · 本周页面 {2} 人有排名(抓取于 {3})',
    cwNowThin: '<b>本周状态:暂未计入。</b>今天的专家页还太薄。文件里没有"多少位专家投了票",所以用"最好名次与最差名次之差 ÷ 标准差"反推等效人数:本周 {0};回测用的周五存档页最低 {1},中位 {2}。权重是在成熟页面上学到的,在本周页面达到存档最低水平之前,这一步不动任何数字;之后的每日更新会自动计入。模拟表明"人少"本身几乎不损失收益,这道闸防的是周初提交者不具代表性,存档里没有样本能验证这一点(见实验记录)。',
    cwNowOn: '<b>本周状态:已计入。</b>本周专家页的等效人数 {0}(存档最低 {1},中位 {2}),{3} 名球员的数字因此改变。开赛后才下载到的页面不用于该场球员。',
    cwNowOff: '<b>本周状态:未改变任何数字。</b>本周专家页的等效人数 {0}(存档最低 {1},中位 {2})。',
    cwH5: '等效专家数:本周 / 存档最低 / 中位', cwH5t: '由每页前 24 名球员的(最差名次 − 最好名次)÷ 标准差反推(n 个正态样本的期望极差 = d2(n) × 标准差)。名次是离散且有下界的,所以它是比较页面厚薄的尺子,不是人头数', cwH6: '本周', cwNo: '未成熟', cwYes: '计入', cwIdle: '权重为 0',
    cwF1: '单独看,它并不更准', cwF1p: '把排名按"名次移植"换成分数(同一周同一位置,专家排第 k 的球员拿走共识预测里第 k 高的分数):MAE {0},行业共识 {1}({2} 个样本)。排名本身不是更好的预测。',
    cwF2: '但它知道共识不知道的事', cwF2p: '专家与共识的分歧里有共识没有的信息,目前只在 {0} 成立:生效的 {1} 个样本 MAE {2} → {3}(t = {4})。{5} 上没有,权重或置信度为 0,数字不动。',
    cwF3: '两个被否决的用法', cwF3p: '专家之间吵得越凶 ≠ 球员越难预测:分歧度对误差大小没有预测力(t < 1)。另外,存档是周五抓取的,已打完周四比赛的球员排名疑似带赛后信息,这 {0} 行在回测里一律不用。',
    cwH1: '单独 MAE(专家 / 共识)', cwH1t: '名次移植后的专家分数与行业共识各自的平均误差,同一批样本', cwH2: '权重', cwH3: '实际权重', cwH3t: '权重 × 置信度:专家换算分与当前数字之差有多少计入最终预测', cwH4: '生效样本 MAE',
    cwNote: '做法:最终数字 += 置信度 × 权重 × clip(专家换算分 − 当前数字, ±{0})。权重是此前各周的收缩最小二乘(限制在 0–1),置信度是这一步自己样本外改善的超额概率,两者都只用更早的周。±{0} 沿用第 8 层学到的截断值,没有为这一步另调。本周用每天更新的排名页;回测用每周五的存档,所以回测略保守。',
    exT: '第三个外部意见(观察中)· ESPN 预测', exS: 'ESPN Fantasy 的每周预测(PPR)· 存档 {0} 周 · 覆盖 {1} 的样本 · 本周 {2} 人有预测(抓取于 {3})',
    exNowOn: '<b>本周状态:已计入。</b>按规则目前只有 {0} 生效:{1} 名球员的数字因此改变,单人最多 {2} 分。其余位置的权重或置信度为 0,数字不动。',
    exNowOff: '<b>本周状态:未改变任何数字。</b>目前没有任何位置的置信度大于 0。', exNowNone: '<b>本周状态:没有抓到 ESPN 的本周预测。</b>这一步本周不动任何数字。',
    exF1: '单独看,它不如行业共识', exF1p: 'ESPN 自己的预测 MAE {0},行业共识 {1}({2} 个样本),两者相关 {3}。直接把两者取平均是 {4};这个便宜大部分已被第 8 层和专家排名拿走,所以下面只看"在现有数字之上还剩多少"。',
    exF2: '有一个位置看起来有效,但证据不够', exF2p: '在已含专家排名的数字之上,按规则目前会生效的只有 {0}:{1}。单独与行业共识比,各位置赢下的赛季数是 {2}。但整个步骤算上早期曾短暂生效、后来被置信度关掉的位置,累计动过 {3} 个样本,MAE {4} → {5}(t = {6});全部样本 {7} → {8},{9} 周变好、{10} 周变差。两个来源 × 四个位置 × 三种接法里出现一个 t ≈ 2 并不稀奇,而且换一种接法(去偏、名次移植),“有效”的位置就变了(见实验记录)。',
    exOn1: '{0} 个样本 MAE {1} → {2}(t = {3})', exWatch: '观察',
    exNowShadow: '<b>本周状态:只观察,不改数字。</b>这一步整体的样本外战绩是 t = {0}({1} 个样本,MAE {2} → {3}),没有达到采纳线 t ≥ {4}。按规则它本周会改动 {5} 名 {6} 球员、单人最多 {7} 分;这些改动<b>没有</b>计入任何数字,ESPN 的预测只在球员页里作对照。',
    espnShadow: 'ESPN 预测:{0} 分(PPR)。只作对照,不计入数字;若按规则计入,会是 {1} 分。', l8cS: '第三个外部意见(ESPN 自己的预测)也回测过:整体战绩不显著,只展示、不计入。',
    exF3: '不是"消息更晚"的假象', exF3p: 'ESPN 的存档数字在开赛那一刻冻结,而我们周中就去读,回测可能因此偏乐观。检验:如果 {4} 的增量来自临场消息,它应该集中在“有技术位置球员出战存疑”的球队周。结果:无人存疑的球队周每样本改善 {0}({1} 个),有人存疑的 {2}({3} 个),看不出差别。这一条对它有利,但改变不了上面“整体不显著”的结论。',
    exF3none: '目前没有生效的位置,无从检验。',
    exH1: '单独 MAE(ESPN / 共识)', exH1t: 'ESPN 预测与行业共识各自的平均误差,同一批样本', exH2: '对共识', exH2t: '单独对比:赢下的赛季数,以及配对 t(正数 = ESPN 更准)', exH4: '偏差', exH4t: 'ESPN 预测减实际得分的平均值;正数 = 整体偏高',
    exNote: '规则与专家排名相同:若计入,最终数字 += 置信度 × 权重 × clip(ESPN 预测 − 当前数字, ±{0}),权重和置信度都只用更早的周,没有新调任何参数。表里的权重、置信度和“生效样本”是按这条规则逐周回测出来的影子账,每天重算。是否计入不是自动的:整体战绩达到 t ≥ {1}(专家排名被采纳时是 1.76;“开球前名单”在 t = 1.0 时被否决)才会重新评估。ESPN 给不到 0.5 分的球员视为“没有预测”,不是“预测为 0”。',
    fEspn: 'ESPN 预测(第三外部意见)', espnLine: 'ESPN 预测:{0} 分(PPR),计入 {1} 分。', espnIdle: 'ESPN 预测:{0} 分(PPR)。{1} 位置上这一步目前权重为 0,不计入。', espnZero: 'ESPN 本周几乎没有给他分数({0}),视为没有预测,不计入。',
    l8c: '第三个外部意见是 ESPN 自己的预测,规则相同;目前只在 {0} 有效,本周改动 {1} 名球员的数字。',
    nbT: '实验记录', nbS: '{0} · 样本 {1} · 共 {2} 项:采纳 {3},否决 {4}', nbH1: '结论', nbH2: '试了什么', nbH3: '指标:之前 → 之后',
    nbNote: '这一栏是手记,不随每日更新重算;上面各板块里的数字才是每天重算的。被否决的实验同样保留:避免以后重复试,也方便检查我有没有只挑好看的说。',
    nb_adopted: '采纳', nb_rejected: '否决', nb_guard: '防护', nb_blocked: '受阻',
  });
  Object.assign(L.en, {
    sSure: '±3 certainty', w3Tip: 'Most likely window {0}–{1} pts · simulated chance of landing in it {2}', lgW3: 'Most likely 6-point window (numbers below = window · chance)',
    fCrowd: 'Expert consensus (2nd outside opinion)', ecrLine: 'Expert consensus rank: {0} #{1} (spread ±{2}); rank transplant = {3} pts (PPR); moves the number by {4}.', ecrAt: 'scraped {0}',
    ecrThin: 'Expert consensus rank: {0} #{1} (spread ±{2}); rank transplant = {3} pts (PPR). <b>Not used this week yet</b>: the page is worth only about {4} experts, and the weight was learned on Friday pages worth at least {5}; a later daily refresh picks it up once the page has filled.',
    ecrLate: 'Expert consensus rank: {0} #{1}. This page (scraped {2}) cannot be shown to be older than his game, so the leak guard drops it.', ecrNoC: 'Expert consensus rank: {0} #{1}. The consensus has no projection for him, so the rank cannot be turned into points and is not used.',
    sureNote: 'Sorted by ±3 certainty, players projected under 5 points come last: they look certain only because they barely play.',
    l8b: 'A second outside opinion follows: the FantasyPros expert consensus ranking, turned into points and weighted per position; in the back-test it helps {0} only.', l8bThin: 'This week\'s page is still too thin and is not used yet.', l8bLive: 'It is in this week\'s numbers.', l8bNone: 'No usable expert page this week.',
    anCd: 'Most of the share error is dice', anCdp: 'Volume error is {0} (team total {1}, own share {2}). Taking the share error apart: {3} of it is the pure chance of which player a given ball goes to; per-play efficiency is {4} dice and touchdowns {5}. The last version called share the main improvable part; that is withdrawn. Only the small remainder can be improved.',
    anCfQ: 'QB confidence is too high: the model said {0}, the result was {1}. Rescaling the spread by position, a per-position ratio and an isotonic map all failed to improve it in the back-test (see the lab notebook), so it is published as is.',
    dfT: 'The dice floor', dfS: 'Take an oracle who knows every player\'s true share, true efficiency and true touchdown rate for the game, and even how many passes and runs the team will actually call. How much error is left?',
    dfA: 'The oracle\'s mean error', dfAp: 'That much comes from dice alone. The gap to it is {0} pts: the most any method could ever remove, and less in truth, because the oracle was handed the team\'s actual play counts for free.',
    dfB: 'The oracle\'s ±3 ceiling', dfBp: 'That is his hit rate when he quotes the densest window; quoting the expected value he gets {0} (we get {1}). Within ±5: {2} (we get {3}). "Everyone within 3 points" does not exist physically.',
    dfC: 'Share of the error that is dice', dfCs: 'by variance', dfCp: 'The oracle\'s RMSE is {0}, ours {1}. The remainder still contains the uncertainty of team play volume, interceptions and fumbles, none of which is counted as dice here.', dfOurs: 'ours',
    df_share: 'Own share', df_play: 'Per-play efficiency', df_score: 'Touchdowns', df_team: 'Team volume', df_other: 'Other (INT, fumbles, 2-pt)',
    dfTip_share: 'Whether each team target / carry went to him: Binomial(actual team total, share)', dfTip_play: 'What each of his targets / carries / attempts produced: resampled from real plays around the same player\'s same-game average', dfTip_score: 'Whether a touchdown came: Binomial(opportunities, rate)',
    dfTip_team: 'The team ran more or fewer plays than expected: not counted as dice, all treated as improvable', dfTip_other: 'Interceptions, fumbles, two-point plays: not counted as dice', dfNA: 'not counted',
    dfP: 'Part by part: how much of the miss is dice', dfPS: 'RMS, points', dfH1: 'Source', dfH2: 'Our actual error', dfH3: 'Dice floor', dfH4: 'Dice share (variance)', dfH5: 'Most that could be removed',
    dfNote: 'Method: {0} simulations per player-week. Per-play standard deviation (points per play): WR target {1}, RB carry {2}, QB attempt {3}. Touchdown rates are first calibrated to actual totals by position; the three parts are independent. It is a lower bound: shocks shared within a game (a quarterback\'s off day, an injury exit) are not included.',
    dfQ: 'By position and projection level', dfQS: 'ours vs the oracle', dfF: 'floor', dfFb: 'best window', dfSh: 'dice share',
    cwT: 'Second outside opinion · expert consensus ranking', cwS: 'FantasyPros expert consensus · {0} archived weeks · covers {1} of rows · {2} players ranked on this week\'s page (scraped {3})',
    cwNowThin: '<b>This week: not used yet.</b> Today\'s page is still too thin. The file does not say how many experts filed, so the number is inferred from (worst rank − best rank) ÷ standard deviation: this week {0}; the Friday pages of the back-test are never below {1}, median {2}. The weight was learned on mature pages, so until this week\'s page reaches the archive\'s own minimum the step moves nothing; a later daily refresh picks it up by itself. A simulation shows that fewer experts as such cost almost nothing; the gate is there because early filers may not be representative, which no archived page can test (see the lab notebook).',
    cwNowOn: '<b>This week: in the numbers.</b> This week\'s page is worth {0} experts (archive minimum {1}, median {2}); {3} players\' numbers move. A page downloaded after a kickoff is not used for the players of that game.',
    cwNowOff: '<b>This week: no number moved.</b> This week\'s page is worth {0} experts (archive minimum {1}, median {2}).',
    cwH5: 'Experts: now / min / med.', cwH5t: 'Inferred from (worst − best) ÷ sd over the 24 best-ranked players of each page (the expected range of n normal draws is d2(n) × sd). Ranks are discrete and bounded, so this is a yardstick for comparing pages, not a head count', cwH6: 'This week', cwNo: 'too thin', cwYes: 'in use', cwIdle: 'weight 0',
    cwF1: 'On its own it is not more accurate', cwF1p: 'Ranks become points by rank transplant (within a week and position, the player ranked k-th takes the k-th highest consensus projection): MAE {0} against {1} for the consensus ({2} rows). The ranking is not a better forecast.',
    cwF2: 'But it knows something the consensus does not', cwF2p: 'Where the experts disagree with the consensus there is information the consensus lacks, currently only for {0}: on the {1} rows it moved, MAE {2} → {3} (t = {4}). Not for {5}: weight or dial is 0 and the number does not move.',
    cwF3: 'Two uses that were rejected', cwF3p: 'Louder disagreement among experts does not mean a harder player: it has no power to predict the size of the miss (t < 1). And because the archive is a Friday scrape, ranks of players whose Thursday game was over look contaminated; those {0} rows are never used in the back-test.',
    cwH1: 'MAE alone (exp. / cons.)', cwH1t: 'Mean error of the transplanted expert points and of the consensus on identical rows', cwH2: 'Weight', cwH3: 'Eff. weight', cwH3t: 'weight × dial: how much of the gap between expert points and the current number enters the final projection', cwH4: 'Moved-row MAE',
    cwNote: 'Rule: final += dial × weight × clip(expert points − current number, ±{0}). The weight is a shrunk least-squares fit on earlier weeks (kept in 0–1); the dial is the excess probability that this step has helped out of sample; both use earlier weeks only. ±{0} is the clip layer 8 learned, not tuned here. The live week uses the daily page; the back-test uses the Friday archive, so the back-test is slightly conservative.',
    exT: 'Third outside opinion (on watch) · ESPN projections', exS: 'ESPN Fantasy weekly projections (PPR) · {0} archived weeks · covers {1} of rows · {2} players projected this week (fetched {3})',
    exNowOn: '<b>This week: in the numbers.</b> By the rule only {0} is active now: {1} players\' numbers move, by at most {2} points each. Elsewhere weight or dial is 0 and nothing moves.',
    exNowOff: '<b>This week: no number moved.</b> No position has a dial above 0 at the moment.', exNowNone: '<b>This week: ESPN\'s projections for the week could not be fetched.</b> The step moves nothing this week.',
    exF1: 'On its own it is worse than the consensus', exF1p: 'ESPN\'s own projection has MAE {0} against {1} for the consensus ({2} rows); the two correlate at {3}. A plain average of the two gives {4}; most of that is already taken by layer 8 and the expert ranking, so what matters below is what is left on top of the current number.',
    exF2: 'One position looks good, on too little evidence', exF2p: 'On top of the number that already holds the expert ranking, the rule would currently activate {0} only: {1}. Alone against the consensus, seasons won per position are {2}. But counting the positions that were briefly active before their dial closed, the step has moved {3} rows, MAE {4} → {5} (t = {6}); all rows {7} → {8}, {9} weeks better and {10} worse. With two sources, four positions and three wirings, one cell at t ≈ 2 is nothing rare, and under another wiring (de-biased, rank transplant) the position that “works” changes (see the lab notebook).',
    exOn1: '{0} rows, MAE {1} → {2} (t = {3})', exWatch: 'on watch',
    exNowShadow: '<b>This week: watched, not used.</b> The out-of-sample record of the step as a whole is t = {0} ({1} rows, MAE {2} → {3}), short of the bar for admission, t ≥ {4}. By the rule it would move {5} {6} players this week, by at most {7} points each; <b>none</b> of that is in any number, and ESPN\'s projection only appears on the player pages for comparison.',
    espnShadow: 'ESPN projection: {0} pts (PPR). Shown for comparison only; under the rule it would move the number by {1}.', l8cS: 'A third outside opinion, ESPN\'s own projection, was back-tested too: its record as a whole is not significant, so it is shown but not used.',
    exF3: 'Not a late-news artefact', exF3p: 'ESPN\'s archived numbers were frozen at kickoff, while the live page is read mid-week, so the back-test could flatter it. Check: if the {4} edge were late news it would sit in team-weeks where a skill player carried a game-status doubt. Result: {0} per row in team-weeks with no doubt ({1} rows), {2} where there was one ({3} rows). No visible difference. That speaks for it, but does not change the verdict above: not significant as a whole.',
    exF3none: 'No position is active, so there is nothing to check.',
    exH1: 'MAE alone (ESPN / cons.)', exH1t: 'Mean error of ESPN\'s projection and of the consensus on identical rows', exH2: 'vs cons.', exH2t: 'Alone against the consensus: seasons won, and the paired t (positive = ESPN closer)', exH4: 'Bias', exH4t: 'Mean of ESPN projection minus actual points; positive = too high on average',
    exNote: 'The rule is the one of the expert ranking: if used, final += dial × weight × clip(ESPN projection − current number, ±{0}), weight and dial from earlier weeks only, no new parameter. Weights, dials and moved rows in the table are the shadow record of that rule, walked forward week by week and recomputed daily. Admission is not automatic: the step is reviewed again once its whole record reaches t ≥ {1} (the expert ranking was admitted at 1.76; the kickoff-actives idea was turned down at t = 1.0). A player ESPN gives less than 0.5 points counts as not projected, not as projected at zero.',
    fEspn: 'ESPN projection (3rd outside opinion)', espnLine: 'ESPN projection: {0} pts (PPR); moves the number by {1}.', espnIdle: 'ESPN projection: {0} pts (PPR). For {1} this step currently has weight 0 and is not used.', espnZero: 'ESPN gives him next to nothing this week ({0}); treated as not projected and not used.',
    l8c: 'A third outside opinion, ESPN\'s own projection, goes through the same rule; it currently helps {0} only and moves {1} players\' numbers this week.',
    nbT: 'Lab notebook', nbS: '{0} · sample {1} · {2} entries: {3} adopted, {4} rejected', nbH1: 'Verdict', nbH2: 'What was tried', nbH3: 'Metric: before → after',
    nbNote: 'This is a hand-kept notebook and is not recomputed by the daily refresh; the numbers in the sections above are. Rejected experiments stay on the page so they are not repeated, and so you can check that only the flattering ones were not the ones reported.',
    nb_adopted: 'adopted', nb_rejected: 'rejected', nb_guard: 'guard', nb_blocked: 'blocked',
  });
  /* ---- the dice floor: what an oracle could not call either ---- */
  function floorBlock(A) {
    const F = A.floor; if (!F || !F.all) return '';
    const a = F.all, L = A.likely, P = ['QB', 'RB', 'WR', 'TE'];
    const tile = (lab, val, sub, txt) => `<div class="rpt cl"><div class="rl">${lab}</div><div class="rv">${val}</div><div class="rs">${sub}</div><p>${txt}</p></div>`;
    const tiles = [
      tile(t('dfA'), a.mae_floor.toFixed(2), `${t('dfOurs')} ${a.mae.toFixed(2)}`, t('dfAp', (a.mae - a.mae_floor).toFixed(2))),
      tile(t('dfB'), pct(a.w3_floor_best, 1), `${t('dfOurs')} ${L ? pct(L.mode, 1) : pct(a.w3, 1)}`, t('dfBp', pct(a.w3_floor, 1), pct(a.w3, 1), pct(a.w5_floor, 1), pct(a.w5, 1))),
      tile(t('dfC'), pct(a.var_share), t('dfCs'), t('dfCp', a.rmse_floor.toFixed(2), a.rmse.toFixed(2))),
    ].join('');
    const KEYS = [['share', '#12a37f'], ['play', '#e39a00'], ['score', '#c8437f'], ['team', '#2a6fdb'], ['other', '#8b9099']];
    const part = (v) => KEYS.map(([k, col]) => { const x = v.parts[k], dice = x.dice == null ? null : Math.min(x.dice, 1), left = x.floor == null ? null : Math.sqrt(Math.max(x.obs * x.obs - x.floor * x.floor, 0));
      return `<tr class="static" data-tip="${esc(t('df_' + k))}\n${esc(t('dfTip_' + k))}"><td><i class="dot" style="background:${col}"></i><b>${t('df_' + k)}</b></td><td class="n">${x.obs.toFixed(2)}</td><td class="n">${x.floor == null ? '<span class="dim">–</span>' : x.floor.toFixed(2)}</td>
        <td style="min-width:96px">${dice == null ? `<span class="dim">${t('dfNA')}</span>` : `<div class="ob" style="grid-template-columns:1fr 44px"><div class="obt"><i style="width:${(dice * 100).toFixed(1)}%;background:${col}"></i></div><b>${pct(dice)}</b></div>`}</td><td class="n ${left != null && left < 1 ? 'dim' : ''}">${left == null ? `≤ ${x.obs.toFixed(2)}` : `≤ ${left.toFixed(2)}`}</td></tr>`; }).join('');
    const prow = (lab, v) => `<tr class="static"><td>${lab}</td><td class="n dim">${v.n}</td><td class="n"><b>${v.mae.toFixed(2)}</b></td><td class="n">${v.mae_floor.toFixed(2)}</td><td class="n"><b>${pct(v.w3, 1)}</b></td><td class="n">${pct(v.w3_floor, 1)}</td><td class="n">${pct(v.w3_floor_best, 1)}</td><td class="n dim">${pct(v.var_share)}</td></tr>`;
    const posT = prow(`<b>${t('all')}</b>`, a) + P.filter((k) => F.pos[k]).map((k) => prow(posChip(k), F.pos[k])).join('') + (F.buckets || []).map((b) => prow(`<span class="dim">${t('anK1')}</span> <b>${b.hi > 90 ? b.lo + '+' : b.lo + '–' + b.hi}</b>`, b)).join('');
    return `<div class="dfl"><h4 class="subh">${t('dfT')}<small>${t('dfS')}</small></h4>
      <div class="rpts r3">${tiles}</div>
      <div class="g2 tight" style="border-top:1px solid var(--line-2)"><div><h4 class="subh">${t('dfP')}<small>${t('dfPS')}</small></h4><div class="tablebox"><table class="grid"><thead><tr><th>${t('dfH1')}</th><th class="n">${t('dfH2')}</th><th class="n">${t('dfH3')}</th><th>${t('dfH4')}</th><th class="n">${t('dfH5')}</th></tr></thead><tbody>${part(a)}</tbody></table></div>
        <div class="pad note">${t('dfNote', F.sims, F.per_play.rec_WR, F.per_play.rush_RB, F.per_play.pass_QB)}</div></div>
      <div><h4 class="subh">${t('dfQ')}<small>${t('dfQS')}</small></h4><div class="tablebox"><table class="grid"><thead><tr><th></th><th class="n">${t('rpPn')}</th><th class="n">MAE</th><th class="n">${t('dfF')}</th><th class="n">±3</th><th class="n">${t('dfF')}</th><th class="n">${t('dfFb')}</th><th class="n">${t('dfSh')}</th></tr></thead><tbody>${posT}</tbody></table></div></div></div></div>`;
  }
  /* ---- second outside opinion: the expert consensus ranking ---- */
  const CPOS = ['QB', 'RB', 'WR', 'TE'];
  const crowdOn = () => (B && B.crowd && B.crowd.pos ? CPOS.filter((k) => B.crowd.pos[k] && B.crowd.pos[k].w * B.crowd.pos[k].dial > 0) : []);
  const crowdThin = () => { const X = B && B.crowd && B.crowd.experts; return !!X && crowdOn().some((k) => X[k] && X[k].thin); };
  const crowdMoved = () => H.players.filter((p) => p.ecr && p.ecr.adj).length;
  function ecrLine(p) {
    const e = p.ecr; if (!e || e.rank == null) return '';
    const X = B && B.crowd && B.crowd.experts && B.crowd.experts[p.pos], d = `<span class="dim">${t('ecrAt', e.date || '–')}</span>`;
    if (e.pts == null) return '<br>' + t('ecrNoC', p.pos, f1(e.rank));
    if (e.late) return '<br>' + t('ecrLate', p.pos, f1(e.rank), e.date || '–');
    if (e.thin && X) return '<br>' + t('ecrThin', p.pos, f1(e.rank), f1(e.sd), f1(e.pts), X.live == null ? '–' : Math.round(X.live), X.min == null ? '–' : Math.round(X.min)) + ' ' + d;
    return '<br>' + t('ecrLine', p.pos, f1(e.rank), f1(e.sd), f1(e.pts), `<b>${sg(e.adj, 2)}</b>`) + ' ' + d;
  }
  function crowdBlock() {
    const C = B && B.crowd; if (!C || !C.pos || !C.score) return '';
    const P = CPOS, sc = C.score, X = C.experts || {}, find = (h, x) => `<div class="fnd"><h4>${h}</h4><p>${x}</p></div>`;
    const on = crowdOn(), off = P.filter((k) => !on.includes(k)), moved = crowdMoved(), thin = crowdThin();
    const nx = (v) => (v == null ? '–' : v >= 399 ? '400+' : v.toFixed(0));
    const rows = P.map((k) => { const v = C.pos[k] || {}, a = (C.by_pos || {})[k] || {}, h = (C.h2h || {})[k] || {}, eff = (v.w || 0) * (v.dial || 0), x = X[k] || {};
      return `<tr class="static"><td>${posChip(k)}</td><td class="n">${h.ecr == null ? '–' : h.ecr.toFixed(2)} <span class="dim">/ ${h.cons == null ? '–' : h.cons.toFixed(2)}</span></td><td class="n">${(v.w || 0).toFixed(2)}</td><td class="n ${v.dial > 0 ? 'up' : 'dim'}"><b>${pct(v.dial || 0)}</b></td><td class="n dim">${sg(v.t, 2)}</td>
        <td class="n ${eff > 0 ? '' : 'dim'}"><b>${eff.toFixed(2)}</b></td><td class="n dim">${a.n ? a.n.toLocaleString() : '0'}</td><td class="n">${a.n ? `${a.before.toFixed(3)} → <b class="${a.after < a.before ? 'up' : 'dn'}">${a.after.toFixed(3)}</b>` : '<span class="dim">–</span>'}</td>
        <td class="n"><b class="${x.thin ? 'dn' : ''}">${nx(x.live)}</b> <span class="dim">/ ${nx(x.min)} / ${nx(x.med)}</span></td><td>${x.live == null ? '<span class="dim">–</span>' : `<span class="tag nb ${x.thin ? 'guard' : eff > 0 ? 'adopted' : 'rejected'}">${t(x.thin ? 'cwNo' : eff > 0 ? 'cwYes' : 'cwIdle')}</span>`}</td></tr>`; }).join('');
    const lv = P.filter((k) => X[k] && X[k].live != null), now = lv.length ? t(moved ? 'cwNowOn' : thin ? 'cwNowThin' : 'cwNowOff', lv.map((k) => `${k} ${nx(X[k].live)}`).join(' · '), lv.map((k) => `${k} ${nx(X[k].min)}`).join(' · '), lv.map((k) => `${k} ${nx(X[k].med)}`).join(' · '), moved) : '';
    return `<section class="card lab"><h3>${t('cwT')}<small>${t('cwS', C.weeks, pct(C.cover), C.live_seen == null ? C.live_n : C.live_seen, C.live_date || '–')}</small></h3>
      ${now ? `<div class="pad note cwn ${moved ? 'on' : ''}">${now}</div>` : ''}
      <div class="fnds">${find(t('cwF1'), t('cwF1p', C.mae_ecr == null ? '–' : C.mae_ecr.toFixed(3), C.mae_cons == null ? '–' : C.mae_cons.toFixed(3), C.n.toLocaleString()))}
        ${find(t('cwF2'), t('cwF2p', on.join(' / ') || '–', sc.applied_n.toLocaleString(), `<b>${sc.applied_before == null ? '–' : sc.applied_before.toFixed(3)}</b>`, `<b>${sc.applied_after == null ? '–' : sc.applied_after.toFixed(3)}</b>`, sc.t == null ? '–' : sg(sc.t, 2), off.join(' / ') || '–'))}
        ${find(t('cwF3'), t('cwF3p', C.thursday_dropped.toLocaleString()))}</div>
      <div class="tablebox" style="border-top:1px solid var(--line-2)"><table class="grid"><thead><tr><th>${t('tlPos')}</th><th class="n" data-tip="${esc(t('cwH1t'))}">${t('cwH1')}</th><th class="n">${t('cwH2')}</th><th class="n">${t('tlW')}</th><th class="n">${t('tlTt')}</th><th class="n" data-tip="${esc(t('cwH3t'))}">${t('cwH3')}</th><th class="n">${t('tlN')}</th><th class="n">${t('cwH4')}</th><th class="n" data-tip="${esc(t('cwH5t'))}">${t('cwH5')}</th><th>${t('cwH6')}</th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="pad note">${t('cwNote', C.clip)}</div></section>`;
  }
  /* ---- third outside opinion: ESPN's own projection ---- */
  const espnOn = () => (B && B.espn && B.espn.pos ? CPOS.filter((k) => B.espn.pos[k] && B.espn.pos[k].w * B.espn.pos[k].dial > 0) : []);
  const espnMoved = () => H.players.filter((p) => p.espn && p.espn.adj).length;
  const espnLive = () => !!(B && B.espn && B.espn.live);
  function espnLine(p) {
    const e = p.espn; if (!e || e.pts == null || !B || !B.espn) return '';
    if (!e.ok) return '<br>' + t('espnZero', f1(e.pts));
    if (!espnOn().includes(p.pos)) return '<br>' + t('espnIdle', f1(e.pts), p.pos);
    return '<br>' + (espnLive() ? t('espnLine', f1(e.pts), `<b>${sg(e.adj, 2)}</b>`) : t('espnShadow', f1(e.pts), sg(e.sh || 0, 2)));
  }
  function espnBlock() {
    const C = B && B.espn; if (!C || !C.pos || !C.score || !C.h2h) return '';
    const P = CPOS, sc = C.score, find = (h, x) => `<div class="fnd"><h4>${h}</h4><p>${x}</p></div>`, on = espnOn(), moved = espnMoved(), BP = C.by_pos || {};
    const live = espnLive(), sh = H.players.filter((p) => p.espn && p.espn.sh), A = C.all || {};
    const mx = Math.max(0, ...H.players.map((p) => Math.abs((p.espn && (live ? p.espn.adj : p.espn.sh)) || 0)));
    const f3 = (v) => (v == null ? '–' : v.toFixed(3)), g4 = (v) => (v == null ? '–' : sg(v, 3));
    const rows = P.map((k) => { const v = C.pos[k] || {}, a = BP[k] || {}, h = C.h2h[k] || {}, eff = (v.w || 0) * (v.dial || 0);
      return `<tr class="static"><td>${posChip(k)}</td><td class="n">${h.x == null ? '–' : h.x.toFixed(2)} <span class="dim">/ ${h.cons == null ? '–' : h.cons.toFixed(2)}</span></td>
        <td class="n"><b class="${h.seasons_won === h.seasons ? 'up' : h.seasons_won === 0 ? 'dn' : ''}">${h.seasons == null ? '–' : `${h.seasons_won}/${h.seasons}`}</b> <span class="dim">t ${h.t == null ? '–' : sg(h.t, 2)}</span></td><td class="n dim">${h.bias == null ? '–' : sg(h.bias, 2)}</td>
        <td class="n">${(v.w || 0).toFixed(2)}</td><td class="n ${v.dial > 0 ? 'up' : 'dim'}"><b>${pct(v.dial || 0)}</b></td><td class="n dim">${sg(v.t, 2)}</td><td class="n ${eff > 0 ? '' : 'dim'}"><b>${eff.toFixed(2)}</b></td>
        <td class="n dim">${a.n ? a.n.toLocaleString() : '0'}</td><td class="n">${a.n ? `${f3(a.before)} → <b class="${a.after < a.before ? 'up' : a.after > a.before ? 'dn' : ''}">${f3(a.after)}</b>` : '<span class="dim">–</span>'}</td>
        <td>${C.live_n ? `<span class="tag nb ${eff > 0 ? (live ? 'adopted' : 'guard') : 'rejected'}">${t(eff > 0 ? (live ? 'cwYes' : 'exWatch') : 'cwIdle')}</span>` : '<span class="dim">–</span>'}</td></tr>`; }).join('');
    const onTxt = on.map((k) => { const a = BP[k] || {}; return `${k} ${t('exOn1', (a.n || 0).toLocaleString(), `<b>${f3(a.before)}</b>`, `<b>${f3(a.after)}</b>`, a.t == null ? '–' : sg(a.t, 2))}`; }).join(';') || '–';
    const won = P.filter((k) => C.h2h[k]).map((k) => `${k} ${C.h2h[k].seasons_won}/${C.h2h[k].seasons}`).join(' · '), F = C.fresh_check;
    const now = !C.live_n ? t('exNowNone') : !live ? t('exNowShadow', sc.t == null ? '–' : sg(sc.t, 2), sc.applied_n.toLocaleString(), f3(sc.applied_before), f3(sc.applied_after), C.bar == null ? '–' : C.bar, sh.length, on.join(' / ') || '–', mx.toFixed(2))
      : moved ? t('exNowOn', on.join(' / ') || '–', moved, mx.toFixed(2)) : t('exNowOff');
    return `<section class="card lab"><h3>${t('exT')}<small>${t('exS', C.weeks, pct(C.cover), C.live_n, C.fresh ? C.fresh.replace('T', ' ').replace('Z', ' UTC') : '–')}</small></h3>
      <div class="pad note cwn ${live && moved ? 'on' : ''}">${now}</div>
      <div class="fnds">${find(t('exF1'), t('exF1p', f3(C.mae_x), f3(C.mae_cons), C.n.toLocaleString(), C.corr == null ? '–' : C.corr.toFixed(2), f3(C.mae_avg)))}
        ${find(t('exF2'), t('exF2p', on.join(' / ') || '–', onTxt, won, sc.applied_n.toLocaleString(), `<b>${f3(sc.applied_before)}</b>`, `<b>${f3(sc.applied_after)}</b>`, sc.t == null ? '–' : sg(sc.t, 2), A.before == null ? '–' : A.before.toFixed(4), A.after == null ? '–' : A.after.toFixed(4), A.weeks_better == null ? '–' : A.weeks_better, A.weeks_worse == null ? '–' : A.weeks_worse))}
        ${find(t('exF3'), F ? t('exF3p', `<b>${g4(F.clean.gain)}</b>`, F.clean.n.toLocaleString(), `<b>${g4(F.doubt.gain)}</b>`, F.doubt.n.toLocaleString(), (F.pos || []).join(' / ')) : t('exF3none'))}</div>
      <div class="tablebox" style="border-top:1px solid var(--line-2)"><table class="grid"><thead><tr><th>${t('tlPos')}</th><th class="n" data-tip="${esc(t('exH1t'))}">${t('exH1')}</th><th class="n" data-tip="${esc(t('exH2t'))}">${t('exH2')}</th><th class="n" data-tip="${esc(t('exH4t'))}">${t('exH4')}</th><th class="n">${t('cwH2')}</th><th class="n">${t('tlW')}</th><th class="n">${t('tlTt')}</th><th class="n" data-tip="${esc(t('cwH3t'))}">${t('cwH3')}</th><th class="n">${t('tlN')}</th><th class="n">${t('cwH4')}</th><th>${t('cwH6')}</th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="pad note">${t('exNote', C.clip, C.bar == null ? '–' : C.bar)}</div></section>`;
  }
  /* ---- lab notebook: everything that was tried, including what did not work ---- */
  function notebookBlock(pre) {
    const N0 = H.notebook; if (!N0 || !N0.items) return '';
    const N = pre ? { ...N0, items: N0.items.filter((x) => x.k.startsWith(pre)) } : N0;
    if (!N.items.length) return '';
    const lg = S.lang === 'zh' ? 'zh' : 'en', cnt = (v) => N.items.filter((x) => x.v === v).length;
    const fm = (m, v) => (v == null ? '–' : m === 'hits' ? (Number.isInteger(v) ? String(v) : (+v).toFixed(1)) : m === '±3' || m === 'P@10' ? pct(v, 1) : m === '15+' ? (+v).toFixed(1) : m === 'Brier' ? v.toFixed(4) : m === 'IC' ? v.toFixed(3) : m === 't' ? sg(v, 2) : m === 'ΔMAE' ? v.toFixed(4) : v.toFixed(3));
    const rows = N.items.map((x) => { const y = x[lg] || x.en; return `<tr class="static"><td><span class="tag nb ${x.v}">${t('nb_' + x.v)}</span></td><td class="nbt"><b>${esc(y.t)}</b><p>${esc(y.d)}</p>${x.m ? `<p class="show-s nbm">${x.m === 'hits' ? t('nbHits') : x.m}${y.w ? ` · ${esc(y.w)}` : ''}: ${x.a == null ? '' : (x.m === 'hits' ? (+x.a).toFixed(1) : fm(x.m, x.a)) + ' → '}<b>${fm(x.m, x.b)}</b>${x.n == null ? '' : ` · n ${x.n.toLocaleString()}`}</p>` : ''}</td>
      <td class="n hide-s">${x.m ? `<span class="dim">${x.m === 'hits' ? t('nbHits') : x.m}</span>${y.w ? `<br><span class="dim nbw">${y.w.split(' · ').map((z) => `<span>${esc(z)}</span>`).join(' · ')}</span>` : ''}<br>${x.a == null ? '' : (x.m === 'hits' ? (+x.a).toFixed(1) : fm(x.m, x.a)) + ' → '}<b>${fm(x.m, x.b)}</b>` : '<span class="dim">–</span>'}</td><td class="n dim hide-s">${x.n == null ? '–' : x.n.toLocaleString()}</td></tr>`; }).join('');
    return `<section class="card lab"><h3>${pre ? t('bdTryT') : t('nbT')}<small>${pre ? t('bdTryS0', N.items.length) : t('nbS', N.date, N.window, N.items.length, cnt('adopted'), cnt('rejected'))}</small></h3>
      ${pre ? `<div class="pad note">${t('bdTryS')}</div>` : ''}
      <div class="tablebox"><table class="grid nbk"><thead><tr><th>${t('nbH1')}</th><th>${t('nbH2')}</th><th class="n hide-s">${pre ? t('bdTryH') : t('nbH3')}</th><th class="n hide-s">${t('rpPn')}</th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="pad note">${pre ? t('bdTryN') : t('nbNote')}</div></section>`;
  }
  /* ---- factor lab ---- */
  const LAB = H.lab || null;
  const fxName = (k) => (k.startsWith('tf_') ? t(k) : t('fx_' + k));
  const dbar = (v, span, w0 = 50) => { const w = clamp(Math.abs(v) / span, 0, 1) * w0; return `<div class="track"><span class="fill ${v < 0 ? 'neg' : ''}" style="${v < 0 ? `right:50%;width:${w}%` : `left:50%;width:${w}%`}"></span></div>`; };
  function labBlock() {
    if (!LAB) return '';
    const sc = LAB.score, gw = LAB.gapw, P = ['QB', 'RB', 'WR', 'TE'], nF = new Set(LAB.factors.map((x) => x.f)).size;
    const find = (h, p) => `<div class="fnd"><h4>${h}</h4><p>${p}</p></div>`;
    const f1 = sc.stack != null ? find(t('flF1'), t('flF1p', `<b>${sc.stack.toFixed(3)}</b>`, `<b>${sc.stack_blend.toFixed(3)}</b>`)) : '';
    const f2 = gw && gw.w ? find(t('flF2'), t('flF2p', `<b>${gw.w.vol.toFixed(2)}</b>`, `<b>${gw.w.eff.toFixed(2)}</b>`, `<b>${gw.w.td.toFixed(2)}</b>`) + ' <span class="dim">' + t('flF2n', gw.rmse_comp.toFixed(3), gw.rmse_blend.toFixed(3), gw.mae_comp.toFixed(3), gw.mae_blend.toFixed(3)) + '</span>') : '';
    const f3 = find(t('flF3'), t('flF3p', sc.applied_n.toLocaleString(), `<b>${sc.applied_before == null ? '–' : sc.applied_before.toFixed(3)}</b>`, `<b>${sc.applied_after == null ? '–' : sc.applied_after.toFixed(3)}</b>`, sc.blend.toFixed(3), sc.final.toFixed(3)));
    const ge = Object.entries(LAB.groups).sort((a, b) => b[1].all - a[1].all), gmax = Math.max(...ge.map((x) => Math.abs(x[1].all)), 0.01);
    const grp = ge.map(([k, v]) => `<div class="imp wide" data-tip="${esc(t('gr_' + k))}\n${P.filter((q) => v[q] != null).map((q) => q + ' ' + sg(v[q], 3)).join(' · ')}\nn=${v.n.toLocaleString()}"><span>${t('gr_' + k)}</span>${dbar(v.all, gmax)}<b class="${v.t >= 2 ? 'up' : v.t <= -2 ? 'dn' : 'dim'}">${sg(v.all, 3)}</b><span class="dim">${t('flGn', sg(v.t, 1))}</span></div>`).join('');
    const pos = P.includes(S.flPos) ? S.flPos : 'RB', md = S.flMode, key = md === 'a' ? 't' : 't_r';
    const rowsF = LAB.factors.filter((x) => x.pos === pos && x[key] != null).sort((a, b) => Math.abs(b[key]) - Math.abs(a[key])).slice(0, 14), imax = Math.max(...rowsF.map((x) => Math.abs(md === 'a' ? x.ic : x.ic_r)), 0.05);
    const live = new Set(((LAB.live || {})[pos] || { feats: [] }).feats);
    const tb = rowsF.map((x) => { const tv = x[key], ic = md === 'a' ? x.ic : x.ic_r; return `<tr class="static" data-tip="${esc(fxName(x.f))}\n${t('flC3')} ${sg(x.ic, 3)} (t ${sg(x.t, 1)})\n${t('flC4')} ${sg(x.ic_r, 3)} (t ${sg(x.t_r, 1)})\n${t('flC6')} ${pct(x.cov)}"><td><b>${fxName(x.f)}</b>${live.has(x.f) ? ` <span class="tag live">${t('flLive')}</span>` : ''}</td><td class="dim">${t('gr_' + x.g)}</td><td class="n">${sg(ic, 3)}</td><td style="min-width:72px"><div class="imp" style="grid-template-columns:1fr;padding:0">${dbar(ic, imax)}</div></td><td class="n ${Math.abs(tv) >= 2 ? (tv > 0 ? 'up' : 'dn') : 'dim'}"><b>${sg(tv, 1)}</b></td></tr>`; }).join('');
    const gt = LAB.gate[pos], lv = (LAB.live || {})[pos];
    return `<section class="card lab"><h3>${t('flT')}<small>${t('flS', nF)}</small></h3>
      <div class="fnds">${f1}${f2}${f3}</div>
      <div class="g2 tight" style="border-top:1px solid var(--line-2)"><div><h4 class="subh">${t('flG')}<small>${t('flGS')}</small></h4><div style="padding:4px 0 12px">${grp}</div></div>
      <div><h4 class="subh">${t('flTb')}<small>${t('flTbS')}</small></h4><div class="toolbar" style="padding:8px 14px"><div class="chips">${P.map((q) => `<button type="button" data-flp="${q}" aria-pressed="${q === pos}">${q}</button>`).join('')}</div><div class="chips"><button type="button" data-flm="r" aria-pressed="${md === 'r'}">${t('flMr')}</button><button type="button" data-flm="a" aria-pressed="${md === 'a'}">${t('flMa')}</button></div></div>
        <div class="tablebox"><table class="grid"><thead><tr><th>${t('flC1')}</th><th>${t('flC2')}</th><th class="n">IC</th><th></th><th class="n">${t('flC5')}</th></tr></thead><tbody>${tb}</tbody></table></div>
        <div class="pad note">${lv ? `${t('flLive')}: ${lv.feats.map((k, i) => `<b>${fxName(k)}</b> ${sg(lv.beta[i], 2)}/σ`).join(' · ')}。` : t('flNone') + '。'} ${gt ? t('flDial', pos, `<b>${pct(gt.w)}</b>`) + ` (t = ${sg(gt.t, 2)}, n = ${gt.n.toLocaleString()})` : ''}</div></div></div></section>`;
  }
  function labDetail(p) {
    if (!LAB || !p.fl || !p.fl.z) return '';
    const sel = LAB.sel[p.pos] || [], gt = LAB.gate[p.pos] || { w: 0 }, c = p.fl.c || {};
    const rows = sel.filter((x) => p.fl.z[x.f] != null).map((x) => { const z = p.fl.z[x.f], good = z * x.t; return `<tr><td>${fxName(x.f)}</td><td style="min-width:90px"><div class="imp" style="grid-template-columns:1fr;padding:0">${dbar(clamp(z, -3, 3) * Math.sign(x.t), 3)}</div></td><td>${sg(z, 2)}</td><td class="dim">${t(x.t > 0 ? 'fsUp' : 'fsDn')} · t ${sg(x.t, 1)}</td><td>${c[x.f] != null ? `<b class="${c[x.f] > 0.04 ? 'up' : c[x.f] < -0.04 ? 'dn' : 'dim'}">${sg(c[x.f], 2)}</b>` : `<span class="dim">${t('fsWatch')}</span>`}</td></tr>`; }).join('');
    if (!rows) return '';
    return `<section class="card"><h3>${t('fsT')}<small>${t('fsS')}</small></h3><div class="tablebox"><table class="mini tcd"><tr><th>${t('flC1')}</th><th></th><th>${t('fsZ')}</th><th>${t('fsD')}</th><th>${t('fsC')}</th></tr>${rows}</table></div>
      <div class="pad note">${t('fsSum', sg(p.fl.raw, 2), p.pos, pct(gt.w || 0), sg(p.fl.adj, 2))}</div></section>`;
  }
  function benchBlock() {
    if (!B) return '';
    const m = H.meta, row = (lab, r, strong) => { const g = r.final.mae / r.cons.mae - 1; return `<tr class="static"><td>${lab}</td><td class="n dim">${r.n.toLocaleString()}</td><td class="n"><b class="${strong ? 'hl' : ''}">${r.final.mae.toFixed(2)}</b></td><td class="n">${r.cons.mae.toFixed(2)}</td><td class="n">${r.raw.mae.toFixed(2)}</td><td class="n dim">${r.naive ? r.naive.mae.toFixed(2) : '–'}</td><td class="n ${g < 0 ? 'up' : 'dn'}">${sgp(g, 1)}</td><td class="n">${r.final.rmse.toFixed(2)} <span class="dim">/ ${r.cons.rmse.toFixed(2)}</span></td><td class="n">${r.final.r.toFixed(3)} <span class="dim">/ ${r.cons.r.toFixed(3)}</span></td></tr>`; };
    const tbl = row(`<b>${t('all')}</b>`, B.all, true) + ['QB', 'RB', 'WR', 'TE'].filter((k) => B.pos[k]).map((k) => row(posChip(k), B.pos[k])).join('') + Object.keys(B.season).map((k) => row(k, B.season[k])).join('');
    const emax = Math.max(...B.edge.map((b) => Math.abs(b.act_minus_cons)), 0.5), fl = flatBin();
    const eRows = B.edge.map((b) => { const w = Math.abs(b.act_minus_cons) / emax * 50, lab = b.lo < -50 ? `≤ ${b.hi}` : b.hi > 50 ? `≥ +${b.lo}` : `${sg(b.lo, 0)} … ${sg(b.hi, 0)}`;
      return `<tr class="static"><td><b>${lab}</b></td><td class="n dim">${b.n.toLocaleString()}</td><td class="n">${sg(b.gap, 2)}</td><td class="n ${b.act_minus_cons > 0.3 ? 'up' : b.act_minus_cons < -0.3 ? 'dn' : 'dim'}"><b>${sg(b.act_minus_cons, 2)}</b></td> <td style="min-width:90px"><div class="imp" style="grid-template-columns:1fr;padding:0"><div class="track"><span class="fill ${b.act_minus_cons < 0 ? 'neg' : ''}" style="${b.act_minus_cons < 0 ? `right:50%;width:${w}%` : `left:50%;width:${w}%`}"></span></div></div></td><td class="n">${pct(b.beat_cons, 1)}${fl ? ` <span class="dim">(${sgp(b.beat_cons - fl.beat_cons, 1)})</span>` : ''}</td></tr>`; }).join('');
    const kd = (lab, r) => (r ? `<tr><td>${lab}</td><td>${r.n.toLocaleString()}</td><td><b>${r.raw.mae.toFixed(2)}</b></td><td>${r.cons.mae.toFixed(2)}</td><td class="${r.raw.mae < r.cons.mae ? 'up' : 'dn'}">${sgp(r.raw.mae / r.cons.mae - 1, 1)}</td><td>${r.raw.r.toFixed(2)} / ${r.cons.r.toFixed(2)}</td></tr>` : '');
    const wks = [...new Set(B.calls.map((r) => r[0]))].sort((a, b) => a - b), cw = S.callWeek && wks.includes(S.callWeek) ? S.callWeek : wks[wks.length - 1], cs = B.calls.filter((r) => r[0] === cw);
    const closer = cs.filter((r) => Math.abs(r[4] - r[7]) < Math.abs(r[5] - r[7])).length, mean = (k) => (cs.length ? cs.reduce((s0, r) => s0 + Math.abs(r[k] - r[7]), 0) / cs.length : 0);
    const cRows = cs.map((r) => { const hm = Math.abs(r[4] - r[7]) < Math.abs(r[5] - r[7]); return `<tr class="static"><td class="who"><span class="tmc">${badge(r[3], 24)}<b>${esc(r[1])}</b> <span class="dim">${posChip(r[2])} ${r[3]}</span></span></td><td class="n">${r[4].toFixed(1)}</td><td class="n">${r[5].toFixed(1)}</td><td class="n"><span class="edge ${r[4] > r[5] ? 'up' : 'dn'}">${sg(r[4] - r[5])}</span></td><td class="n dim">${r[6].toFixed(1)}</td><td class="n"><b>${r[7].toFixed(1)}</b></td><td><span class="win ${hm ? 'h' : 'c'}">${hm ? t('rcH') : t('rcC')}</span></td></tr>`; }).join('');
    const W0 = B.window, ww = B.weeks_won;
    return `<section class="card bench"><h3>${t('bT')}<small>${t('bS', W0[0], W0[1], W0[2], W0[3], B.all.n.toLocaleString())}</small></h3>
        <div class="bigs"><div class="bg f"><b>${B.all.final.mae.toFixed(2)}</b><span>${t('bFinal')}</span></div><div class="bg"><b>${B.all.cons.mae.toFixed(2)}</b><span>${t('bCons')}</span></div><div class="bg"><b>${B.all.raw.mae.toFixed(2)}</b><span>${t('bRaw')}</span></div><div class="bg"><b>${B.all.naive.mae.toFixed(2)}</b><span>${t('bNaive')}</span></div><div class="bg w"><b>${ww.final_beats_cons}<small>/${ww.n}</small></b><span>${t('kWeeks', ww.n)}</span></div></div>
        <div class="tablebox"><table class="grid"><thead><tr><th></th><th class="n">${t('aN')}</th><th class="n">${t('bFinal')}</th><th class="n">${t('bCons')}</th><th class="n">${t('bRaw')}</th><th class="n">${t('bNaive')}</th><th class="n">${t('bVs')}</th><th class="n">${t('bRmse')}</th><th class="n">${t('bR')}</th></tr></thead><tbody>${tbl}</tbody></table></div>
        <div class="pad prose"><p>${t('hon5', B.all.cons.mae.toFixed(2), B.all.final.mae.toFixed(2), B.all.raw.mae.toFixed(2), ww.n, ww.final_beats_cons)}</p><p>${t('hon6')}</p></div></section>
      ${crowdBlock()}${espnBlock()}
      <div class="g2"><section class="card"><h3>${t('bWkT')}</h3><div class="pad">${weekBars(B.weekly)}<div class="note">${t('bWkS', ww.n, ww.final_beats_cons)}</div></div></section>
        <section class="card"><h3>${t('eT')}<small>${t('eS')}</small></h3><div class="tablebox"><table class="grid"><thead><tr><th>${t('eGap')}</th><th class="n">${t('aN')}</th><th class="n">${t('eAvg')}</th><th class="n">${t('eAct')}</th><th></th><th class="n">${t('eBeat')}</th></tr></thead><tbody>${eRows}</tbody></table></div><div class="pad note">${t('eNote', B.slope.toFixed(2))}</div></section></div>
      <div class="g2"><section class="card"><h3>${t('rcT')}<small>${t('rcS', m.season)}</small></h3>
          <div class="bar"><div class="chips">${wks.map((x) => `<button type="button" data-cw="${x}" aria-pressed="${x === cw}">${x}</button>`).join('')}</div><span class="note grow">${t('rcSum', cs.length, closer, mean(4).toFixed(2), mean(5).toFixed(2), mean(6).toFixed(2))}</span></div>
          <div class="tablebox" style="max-height:420px;overflow-y:auto"><table class="grid"><thead><tr><th>${t('player')}</th><th class="n">${t('cRaw')}</th><th class="n">${t('cCons')}</th><th class="n">${t('cGap')}</th><th class="n">${t('cFin')}</th><th class="n">${t('actual')}</th><th>${t('rcWho')}</th></tr></thead><tbody>${cRows}</tbody></table></div></section>
        <section class="card"><h3>${t('kdT')}<small>${t('kdS')}</small></h3><div class="tablebox"><table class="mini"><tr><th></th><th>${t('aN')}</th><th>Hashmark</th><th>${t('bCons')}</th><th>Δ</th><th>r</th></tr>${kd(posChip('K'), B.k)}${kd(posChip('DST'), B.dst)}</table></div></section></div>`;
  }

  /* ================================================================== tactics board
     play calling by situation, run lanes, pass concepts, and the deployment each defense is expected to show */
  Object.assign(L.zh, {
    tbT: '战术板 · {0} 持球', tbS: '{0} 怎么叫战术 × {1} 预计怎么布置(数据截至第 {2} 周)',
    tbCall: '按局面的传球比例', tbCallS: '竖线 = 联盟平均;右侧为联盟排名(1 = 最爱传)', tbRun: '跑球方向', tbRunS: '柱高 = {0} 往这个方向跑的比例;底色 = {1} 在这个方向放的码数(红 = 好跑,蓝 = 难跑)',
    tbCon: '战术概念', tbConS: '{0} 的使用率与效果,以及 {1} 防这类战术时放的 EPA', tbDep: '预计 {0} 的防守布置', tbDepS: '○ {0} 的习惯 · ◇ {1} 平时遇到的 · ● 本场预计 · 竖线联盟平均',
    tbPlan: '比赛计划推演', tbPlanS: '把两边的习惯对在一起得出的结论', tbDepthT: '传球深度', tbCov: '覆盖(上赛季 {0},本赛季数据赛季结束后才公布)',
    s_d1: '1 档 10 码', s_d2l: '2 档长码(7+)', s_d2s: '2 档短码(≤3)', s_d3s: '3 档短码(≤2)', s_d3m: '3 档中码(3–6)', s_d3l: '3 档长码(7+)', s_rz: '红区(早期档)', s_gl: '门线前 5 码', s_lead: '下半场领先 7+', s_trail: '下半场落后 7+',
    g_LE: '左外', g_LT: '左截锋', g_LG: '左护锋', g_MD: '中路', g_RG: '右护锋', g_RT: '右截锋', g_RE: '右外',
    c_pa: '假跑真传', c_motion: '开球前移动', c_screen: '掩护短传', c_rpo: 'RPO', c_gun: '散弹枪 / 手枪', c_nohuddle: '不聚商', c_empty: '空后场', c_first_read: '传给第一读', c_oop: '口袋外出手',
    cUse: '使用率', cEpa: '用时 EPA', cDefEpa: '{0} 放的 EPA', cGunPass: '散弹枪时传球 {0} · 中锋下 {1}',
    d_blitz: '闪击率', d_rush5: '5 人以上冲传', d_box8: '8 人堆箱', d_light: '轻箱(≤6 人)', d_box_avg: '平均箱内人数',
    dSit: '{0} 闪击:早期档 {1} · 3 档短 {2} · 3 档长 {3} · 红区 {4}', dBox: '{0} 堆箱:对手中锋下开球 {1} · 散弹枪 {2}',
    covLine: '{0} 上赛季人盯人 {1}(第 {2}),双高位安全卫 {3}(第 {4}),最常用 {5}。人盯人时放 EPA {6},区域时 {7}。', covOff: '{0} 上赛季面对人盯人 EPA {1},面对区域 {2}。', covNew: '主教练已更换,上赛季的覆盖数据参考价值有限。',
    pScriptF: '盘口让 {0} 分:领先时 {1} 的传球比例是 {2}(联盟 {3}),{4}。', pScriptD: '盘口受让 {0} 分:落后时 {1} 的传球比例是 {2}(联盟 {3}),{4}。', pMoreRun: '跑锋的出手次数有保障', pMorePass: '接球手和四分卫的量有保障', pBalanced: '倾向与联盟差不多',
    pId: '{0} 早期档中性局面传球 {1}(第 {2}),超预期传球率 {3}。{4}', pIdRun: '这是一支先跑后传的进攻。', pIdPass: '这是一支以传为主的进攻。', pIdMid: '跑传比较均衡。', pTrend: '近 4 周早期档传球比例变为 {0}({1})。',
    pRunHit: '跑球突破口:{0} 有 {1} 的跑球走{2}(每次 {3} 码),而 {4} 在这个方向每次放 {5} 码(联盟第 {6} 多)。', pRunWall: '跑球死路:{0} 有 {1} 的跑球走{2},但 {3} 在这里每次只放 {4} 码(联盟第 {5} 少)。',
    pDepthHit: '传球突破口:{0} 在{1}放 EPA {2}/次(联盟第 {3} 多),{4} 有 {5} 的传球打这个深度(自身 EPA {6})。', pDepthWall: '{0} 封得最死的是{1}(EPA {2}/次,第 {3} 少),{4} 有 {5} 的传球打这里。',
    pPA: '假跑真传:{0} 使用率 {1}(第 {2}),用时 EPA {3};{4} 防假跑放 EPA {5}(第 {6} 多)—— {7}。', pPAgood: '可以多用', pPAbad: '对手防得住', pPAmid: '没有明显便宜',
    pMotion: '开球前移动:{0} 使用率 {1}(第 {2});{3} 面对移动时放 EPA {4}(第 {5} 多)。', pScreen: '掩护短传:{0} 使用率 {1}(第 {2});{3} 防掩护放 EPA {4}(第 {5} 多)—— 跑锋接球有额外空间。',
    pBlitz: '预计 {0} 闪击 {1}(联盟 {2};{3} 平时遇到 {4})。{3} 被闪击时 EPA {5},不被闪击时 {6} —— {7}。', pBlitzGood: '闪击反而送分', pBlitzBad: '闪击会压低传球效率', pBlitzFlat: '闪击与否差别不大',
    pBlitz3: '{0} 在 3 档长码闪击 {1}(第 {2})—— {3}。', pBlitz3Hi: '关键档会有额外压力,短传泄压和跑锋接球变多', pBlitz3Lo: '关键档更多靠 4 人冲传加人数覆盖,深传窗口更小',
    pBoxHi: '预计 {0} 用 8 人堆箱 {1}(联盟 {2})。{3} 面对堆箱每次冲 {4} 码,面对轻箱 {5} 码。', pBoxLt: '预计 {0} 轻箱 {1}(联盟 {2})—— 防线后撤防传。{3} 面对轻箱每次冲 {4} 码({5} 次),跑锋效率有上行空间。', pBoxAvg: '预计箱内人数 {0}(联盟 {1}),布置上没有明显倾向。',
    pPace: '节奏:{0} 中性局面每 {1} 秒开一档(第 {2} 快),{3}。', pPaceFast: '总档数偏多,全员的量都会被抬高', pPaceSlow: '总档数偏少,全员的量都会被压低',
    pGo4: '4 档短码 {0} 选择进攻的比例 {1}(联盟 {2},{3} 次)—— {4}。', pGoHi: '进攻延续多,达阵机会更多,踢球手机会更少', pGoLo: '保守,踢球手任意球机会更多',
    pGl: '门线前:{0} 在 5 码内传球 {1}(联盟 {2})—— {3}。', pGlPass: '近端达阵更可能给接球手 / 近端锋', pGlRun: '近端达阵更可能给跑锋',
    pCovMan: '{0} 上赛季人盯人比例 {1}(第 {2}),{3} 上赛季面对人盯人 EPA {4}、面对区域 {5}。仅供参考:本赛季覆盖数据尚未公布。',
    taT: '对手布置预测的核对', taS: '用开赛前的数据预测每场比赛防守方实际的布置比例,再和实际对比(单场平均误差)', taM: '指标', taL: '只用联盟平均', taD: '只看防守方习惯', taTw: '防守方习惯 + 进攻方引来的', taN: '比赛数',
    taNote: '读法:闪击主要由防守方自己的习惯决定,进攻方是谁几乎不改变它;箱内人数则有一部分取决于进攻方。单场比例本身波动很大,这些是倾向,不是保证。布置预测目前只用于分析文字,预测分里只包含闪击与压迫的交互项。',
    sTacBlitz: '预计 {0} 闪击 {1}(联盟 {2})。本队被闪击时每次传球 EPA {3},不被闪击 {4}。', sTacBox: '预计 {0} 轻箱 {1}、8 人堆箱 {2}(联盟 {3} / {4})。本队面对轻箱每次冲 {5} 码,面对堆箱 {6} 码。',
    sTacLane: '{0} 最常跑{1}({2}),{3} 在这个方向每次放 {4} 码(联盟第 {5} 多)。', sTacGl: '门线前 5 码 {0} 传球 {1}(联盟 {2})。', sTacPA: '{0} 假跑真传使用率 {1}(第 {2}),{3} 防假跑放 EPA {4}(第 {5} 多)。',
  });
  Object.assign(L.en, {
    tbT: 'Tactics board · {0} with the ball', tbS: 'How {0} calls plays × how {1} is expected to line up (through week {2})',
    tbCall: 'Pass rate by situation', tbCallS: 'Tick = league average; rank on the right (1 = most pass-heavy)', tbRun: 'Run direction', tbRunS: 'Bar height = share of {0} runs that way; shading = yards {1} allows there (red = soft, blue = stout)',
    tbCon: 'Concepts', tbConS: 'How often {0} uses each and how it works, plus the EPA {1} allows against it', tbDep: 'Expected {0} deployment', tbDepS: '○ {0} habit · ◇ what {1} usually faces · ● expected here · tick = league',
    tbPlan: 'Game-plan read', tbPlanS: 'What follows from putting the two sets of habits together', tbDepthT: 'Pass depth', tbCov: 'Coverage (last season, {0}; this season is only published after it ends)',
    s_d1: '1st & 10', s_d2l: '2nd & long (7+)', s_d2s: '2nd & short (≤3)', s_d3s: '3rd & short (≤2)', s_d3m: '3rd & medium (3–6)', s_d3l: '3rd & long (7+)', s_rz: 'Red zone (early downs)', s_gl: 'Inside the 5', s_lead: 'Up 7+ in 2nd half', s_trail: 'Down 7+ in 2nd half',
    g_LE: 'L end', g_LT: 'L tackle', g_LG: 'L guard', g_MD: 'Middle', g_RG: 'R guard', g_RT: 'R tackle', g_RE: 'R end',
    c_pa: 'Play action', c_motion: 'Pre-snap motion', c_screen: 'Screens', c_rpo: 'RPO', c_gun: 'Shotgun / pistol', c_nohuddle: 'No huddle', c_empty: 'Empty backfield', c_first_read: 'Throws to first read', c_oop: 'Throws outside pocket',
    cUse: 'Usage', cEpa: 'EPA when used', cDefEpa: '{0} allows', cGunPass: 'pass rate {0} from gun · {1} under center',
    d_blitz: 'Blitz rate', d_rush5: '5+ rushers', d_box8: '8-man box', d_light: 'Light box (≤6)', d_box_avg: 'Average box',
    dSit: '{0} blitz: early downs {1} · 3rd short {2} · 3rd long {3} · red zone {4}', dBox: '{0} 8-man boxes: {1} vs under center · {2} vs shotgun',
    covLine: '{0} played man on {1} of dropbacks last season (rank {2}) and two-high on {3} (rank {4}); most used: {5}. EPA allowed {6} in man, {7} in zone.', covOff: '{0} last season: EPA {1} vs man, {2} vs zone.', covNew: 'The head coach changed, so last season\'s coverage picture is of limited use.',
    pScriptF: 'Favoured by {0}: when ahead {1} passes on {2} (league {3}); {4}.', pScriptD: 'Getting {0}: when behind {1} passes on {2} (league {3}); {4}.', pMoreRun: 'running-back volume is protected', pMorePass: 'pass-catcher and QB volume is protected', pBalanced: 'about league-typical',
    pId: '{0} passes on {1} of neutral early downs (rank {2}), {3} over expected. {4}', pIdRun: 'A run-first offense.', pIdPass: 'A pass-first offense.', pIdMid: 'Balanced.', pTrend: 'Over the last 4 weeks that moved to {0} ({1}).',
    pRunHit: 'Run lane: {1} of {0} runs go {2} ({3} a carry) and {4} allows {5} a carry there ({6} most).', pRunWall: 'Run wall: {1} of {0} runs go {2}, but {3} allows only {4} a carry there ({5} fewest).',
    pDepthHit: 'Pass window: {0} allows {2} EPA per throw {1} ({3} most); {4} sends {5} of its throws there (own EPA {6}).', pDepthWall: '{0} is stingiest {1} ({2} EPA per throw, {3} fewest); {4} sends {5} of its throws there.',
    pPA: 'Play action: {0} uses it on {1} (rank {2}) for {3} EPA; {4} allows {5} EPA against it ({6} most): {7}.', pPAgood: 'worth leaning on', pPAbad: 'the defense handles it', pPAmid: 'no clear edge',
    pMotion: 'Motion: {0} uses it on {1} (rank {2}); {3} allows {4} EPA against motion ({5} most).', pScreen: 'Screens: {0} uses them on {1} (rank {2}); {3} allows {4} EPA against screens ({5} most), so backs get extra room as receivers.',
    pBlitz: '{0} is expected to blitz {1} (league {2}; {3} usually sees {4}). {3} EPA when blitzed {5}, when not {6}: {7}.', pBlitzGood: 'blitzing gives points away', pBlitzBad: 'the blitz drags passing efficiency down', pBlitzFlat: 'little difference either way',
    pBlitz3: '{0} blitzes {1} on 3rd & long (rank {2}): {3}.', pBlitz3Hi: 'extra heat on the money down, so more hot throws and back targets', pBlitz3Lo: 'rush four and drop bodies, so smaller deep windows',
    pBoxHi: '{0} is expected to load the box on {1} (league {2}). {3} averages {4} a carry into 8-man boxes and {5} against light ones.', pBoxLt: '{0} is expected to play a light box on {1} (league {2}), sitting back against the pass. {3} averages {4} a carry against light boxes ({5} carries), so there is room for the backs.', pBoxAvg: 'Expected box count {0} (league {1}); nothing unusual.',
    pPace: 'Pace: {0} snaps every {1} seconds in neutral situations ({2} fastest); {3}.', pPaceFast: 'more total plays, which lifts everyone\'s volume', pPaceSlow: 'fewer total plays, which trims everyone\'s volume',
    pGo4: 'On 4th & short {0} goes for it {1} of the time (league {2}, {3} chances): {4}.', pGoHi: 'drives stay alive, so more touchdown chances and fewer kicks', pGoLo: 'conservative, so more field-goal tries',
    pGl: 'Inside the 5, {0} passes on {1} (league {2}): {3}.', pGlPass: 'short touchdowns lean toward receivers and tight ends', pGlRun: 'short touchdowns lean toward the backs',
    pCovMan: '{0} played man on {1} last season (rank {2}); {3} produced {4} EPA vs man and {5} vs zone. Reference only: this season\'s coverage data is not out yet.',
    taT: 'Auditing the deployment forecast', taS: 'Forecast each defense\'s game-level rates from earlier games only, then compare with what it did (mean error per game)', taM: 'Metric', taL: 'League average only', taD: 'Defense habit', taTw: 'Defense habit + what the offense draws', taN: 'Games',
    taNote: 'How to read it: blitzing is driven by the defense\'s own habit and barely changes with the opponent; box counts depend partly on the offense. Single-game rates are noisy, so these are tendencies, not guarantees. The deployment forecast feeds the written analysis; the projection itself only carries the blitz and pressure interaction terms.',
    sTacBlitz: '{0} is expected to blitz {1} (league {2}). This offense: EPA {3} per dropback when blitzed, {4} when not.', sTacBox: '{0} is expected to show light boxes on {1} and 8-man boxes on {2} (league {3} / {4}). This offense: {5} a carry vs light, {6} vs loaded.',
    sTacLane: '{0} runs {1} most ({2}); {3} allows {4} a carry there ({5} most).', sTacGl: 'Inside the 5, {0} passes on {1} (league {2}).', sTacPA: '{0} uses play action on {1} (rank {2}); {3} allows {4} EPA against it ({5} most).',
  });
  const TAC = H.tac || null;
  const tacT = (tm) => (TAC && TAC.teams[tm]) || null;
  const depOf = (g, i) => (TAC && TAC.deploy.games[g.id] ? TAC.deploy.games[g.id][i] : null);
  const e3 = (v) => (v == null ? '–' : sg(v, 2));
  function runLanes(o, dTeam) {
    const O = tacT(o), Dd = tacT(dTeam), lg = TAC.lg.gaps, K = ['LE', 'LT', 'LG', 'MD', 'RG', 'RT', 'RE'], Wd = 560, Ht = 190, cw = (Wd - 12) / 7, mx = Math.max(...K.map((k) => O.off.gaps[k][0] || 0), 0.2);
    const cols = K.map((k, j) => {
      const [sh, ypc, , n] = O.off.gaps[k], dy = Dd.def.gaps[k][1], ly = lg[k][1], h = heat(dy && ly ? Math.log(dy / ly) : 0, 0.3), ink = h.dark ? '#fff' : 'var(--ink)', x = 6 + j * cw, bh = (sh || 0) / mx * 78;
      return `<g data-tip="${esc(t('g_' + k))}\n${o}: ${pct(sh)} · ${f2(ypc)} ypc · n=${n}\n${dTeam}: ${f2(dy)} ypc ${t('uRank', Dd.def.rk['gap_' + k])}/32\nLG ${f2(ly)}"><rect x="${x + 2}" y="6" width="${cw - 4}" height="${Ht - 12}" rx="8" fill="${h.bg}"/>
        <rect x="${x + cw / 2 - 11}" y="${112 - bh}" width="22" height="${Math.max(bh, 2)}" rx="4" fill="${ink}" fill-opacity=".88"/>
        <text x="${x + cw / 2}" y="${106 - bh}" text-anchor="middle" style="fill:${ink};font-size:12px;font-weight:700">${pct(sh)}</text>
        <text x="${x + cw / 2}" y="132" text-anchor="middle" style="fill:${ink};font-size:11.5px">${t('g_' + k)}</text>
        <text x="${x + cw / 2}" y="153" text-anchor="middle" style="fill:${ink};font:800 17px var(--display)">${f1(dy)}</text>
        <text x="${x + cw / 2}" y="170" text-anchor="middle" style="fill:${ink};font-size:10.5px;opacity:.85">${o} ${f1(ypc)}</text></g>`;
    }).join('');
    return `<svg class="zone" viewBox="0 0 ${Wd} ${Ht}" width="100%" role="img" aria-label="${t('tbRun')}">${cols}</svg>`;
  }
  function gauge(key, d, lgv, isPct) {
    const fm = isPct ? (v) => pct(v) : (v) => f2(v), span = isPct ? Math.max(0.16, Math.abs(d.pred - lgv) * 1.6, Math.abs(d.def - lgv) * 1.6, Math.abs(d.off - lgv) * 1.6) : 0.7, lo = lgv - span, x = (v) => clamp((v - lo) / (2 * span) * 100, 2, 98).toFixed(1);
    const dv = d.pred - lgv, big = isPct ? 0.04 : 0.12;
    return `<div class="gz" data-tip="${esc(t('d_' + key))}\n● ${fm(d.pred)}\n○ ${fm(d.def)}\n◇ ${fm(d.off)}\nLG ${fm(lgv)}"><span class="gl">${t('d_' + key)}</span><div class="gt2"><i class="lgt" style="left:50%"></i><i class="od" style="left:${x(d.off)}%"></i><i class="dd" style="left:${x(d.def)}%"></i><i class="pd" style="left:${x(d.pred)}%"></i></div><b class="${dv > big ? 'hot' : dv < -big ? 'cool' : ''}">${fm(d.pred)}</b><span class="dim">${fm(lgv)}</span></div>`;
  }
  function gamePlan(g, i) {
    const o = g.sides[i].team, dTeam = g.sides[1 - i].team, O = tacT(o), Dd = tacT(dTeam), dp = depOf(g, i), out = [];
    if (!O || !Dd) return out;
    const A = O.off, DF = Dd.def, LG = TAC.lg, add = (tone, txt, wgt) => out.push({ tone, txt, wgt }), zh = S.lang === 'zh';
    const spr = i === 1 ? g.spread_home : -g.spread_home;
    if (spr >= 3.5 && A.sit.lead[1] >= 15) { const v = A.sit.lead[0], l = LG.sit.lead[0]; add('n', t('pScriptF', spr.toFixed(1), o, `<b>${pct(v)}</b>`, pct(l), t(v < l - 0.04 ? 'pMoreRun' : v > l + 0.04 ? 'pMorePass' : 'pBalanced')), 3); }
    else if (spr <= -3.5 && A.sit.trail[1] >= 15) { const v = A.sit.trail[0], l = LG.sit.trail[0]; add('n', t('pScriptD', Math.abs(spr).toFixed(1), o, `<b>${pct(v)}</b>`, pct(l), t(v > l + 0.04 ? 'pMorePass' : v < l - 0.04 ? 'pMoreRun' : 'pBalanced')), 3); }
    if (A.early_pass != null) { const r = A.rk.early_pass, tr = A.trend.early_pass, dl = tr != null ? tr - A.early_pass : 0; add('n', t('pId', o, `<b>${pct(A.early_pass)}</b>`, r, sgp(A.proe || 0, 1), t(r <= 9 ? 'pIdPass' : r >= 24 ? 'pIdRun' : 'pIdMid')) + (Math.abs(dl) >= 0.05 ? ' ' + t('pTrend', pct(tr), sgp(dl, 0)) : ''), 2.6 + (Math.abs(dl) >= 0.05 ? 0.6 : 0)); }
    const K = ['LE', 'LT', 'LG', 'MD', 'RG', 'RT', 'RE'].filter((k) => A.gaps[k][3] >= 12 && DF.gaps[k][3] >= 12 && A.gaps[k][0] >= 0.09);
    if (K.length) {
      const sc = (k) => DF.gaps[k][1] - LG.gaps[k][1], best = K.slice().sort((a, b) => sc(b) - sc(a))[0], worst = K.slice().sort((a, b) => sc(a) - sc(b))[0];
      if (sc(best) > 0.35) add('p', t('pRunHit', o, pct(A.gaps[best][0]), t('g_' + best), f1(A.gaps[best][1]), dTeam, `<b>${f1(DF.gaps[best][1])}</b>`, ord(DF.rk['gap_' + best])), 3 + sc(best));
      if (sc(worst) < -0.35 && worst !== best) add('m', t('pRunWall', o, pct(A.gaps[worst][0]), t('g_' + worst), dTeam, `<b>${f1(DF.gaps[worst][1])}</b>`, ord(33 - DF.rk['gap_' + worst])), 2.6 - sc(worst));
    }
    const dk = ['bl', 'sh', 'md', 'dp'], dl2 = { bl: 'depthBL', sh: 'depthSH', md: 'depthMD', dp: 'depthDP' }, ds = (k) => (DF.depth[k][1] ?? 0) - (LG.depth[k][1] ?? 0), bd = dk.slice().sort((a, b) => ds(b) - ds(a))[0], wd = dk.slice().sort((a, b) => ds(a) - ds(b))[0];
    if (ds(bd) > 0.06) add('p', t('pDepthHit', dTeam, t(dl2[bd]), `<b>${e3(DF.depth[bd][1])}</b>`, ord(DF.rk['depth_' + bd]), o, pct(A.depth[bd][0]), e3(A.depth[bd][1])), 2.8 + ds(bd) * 6);
    if (ds(wd) < -0.06 && wd !== bd && A.depth[wd][0] >= 0.15) add('m', t('pDepthWall', dTeam, t(dl2[wd]), `<b>${e3(DF.depth[wd][1])}</b>`, ord(33 - DF.rk['depth_' + wd]), o, pct(A.depth[wd][0])), 2.4 - ds(wd) * 6);
    if (A.c.pa[0] != null && DF.c.pa[1] != null) { const good = DF.rk.epa_pa <= 10 && A.rk.pa <= 16, bad = DF.rk.epa_pa >= 23; if (good || bad || A.rk.pa <= 6) add(good ? 'p' : bad ? 'm' : 'n', t('pPA', o, pct(A.c.pa[0]), A.rk.pa, e3(A.c.pa[1]), dTeam, `<b>${e3(DF.c.pa[1])}</b>`, ord(DF.rk.epa_pa), t(good ? 'pPAgood' : bad ? 'pPAbad' : 'pPAmid')), good ? 3.2 : 2.2); }
    if (A.c.motion[0] != null && DF.c.motion[1] != null && A.rk.motion <= 10 && (DF.rk.epa_motion <= 8 || DF.rk.epa_motion >= 25)) add(DF.rk.epa_motion <= 8 ? 'p' : 'm', t('pMotion', o, pct(A.c.motion[0]), A.rk.motion, dTeam, `<b>${e3(DF.c.motion[1])}</b>`, ord(DF.rk.epa_motion)), 2);
    if (A.c.screen[0] != null && DF.c.screen[1] != null && A.rk.screen <= 10 && DF.rk.epa_screen <= 8) add('p', t('pScreen', o, pct(A.c.screen[0], 1), A.rk.screen, dTeam, `<b>${e3(DF.c.screen[1])}</b>`, ord(DF.rk.epa_screen)), 2.2);
    if (dp && dp.blitz && A.vs.epa_blitz[1] >= 30) { const eb = A.vs.epa_blitz[0], en = A.vs.epa_noblitz[0], df = eb - en, hi = dp.blitz.pred - LG.dep.blitz; add(df > 0.06 ? (hi > 0.03 ? 'p' : 'n') : df < -0.06 ? (hi > 0.03 ? 'm' : 'n') : 'n', t('pBlitz', dTeam, `<b>${pct(dp.blitz.pred)}</b>`, pct(LG.dep.blitz), o, pct(dp.blitz.off), e3(eb), e3(en), t(df > 0.06 ? 'pBlitzGood' : df < -0.06 ? 'pBlitzBad' : 'pBlitzFlat')), 2.6 + Math.abs(hi) * 12 + Math.abs(df) * 3); }
    if (DF.dep.blitz_d3l != null && (DF.rk.blitz_d3l <= 6 || DF.rk.blitz_d3l >= 27)) add('n', t('pBlitz3', dTeam, `<b>${pct(DF.dep.blitz_d3l)}</b>`, DF.rk.blitz_d3l, t(DF.rk.blitz_d3l <= 6 ? 'pBlitz3Hi' : 'pBlitz3Lo')), 2.1);
    if (dp && dp.box8) {
      if (dp.box8.pred - LG.dep.box8 > 0.03 && A.vs.ypc_box8[1] >= 8) add(A.vs.ypc_box8[0] < 3.6 ? 'm' : 'n', t('pBoxHi', dTeam, `<b>${pct(dp.box8.pred)}</b>`, pct(LG.dep.box8), o, f1(A.vs.ypc_box8[0]), f1(A.vs.ypc_light[0])), 2.8);
      else if (dp.light.pred - LG.dep.light > 0.05 && A.vs.ypc_light[1] >= 25) add(A.vs.ypc_light[0] >= 4.5 ? 'p' : 'n', t('pBoxLt', dTeam, `<b>${pct(dp.light.pred)}</b>`, pct(LG.dep.light), o, f1(A.vs.ypc_light[0]), A.vs.ypc_light[1]), 2.8);
      else add('n', t('pBoxAvg', f2(dp.box_avg.pred), f2(LG.dep.box_avg)), 0.8);
    }
    if (A.sit.gl[1] >= 12) { const v = A.sit.gl[0], l = LG.sit.gl[0]; if (Math.abs(v - l) >= 0.1) add('n', t('pGl', o, `<b>${pct(v)}</b>`, pct(l), t(v > l ? 'pGlPass' : 'pGlRun')), 2.5); }
    if (A.pace != null && (A.rk.pace >= 27 || A.rk.pace <= 6)) add('n', t('pPace', o, f1(A.pace), 33 - A.rk.pace, t(A.rk.pace >= 27 ? 'pPaceFast' : 'pPaceSlow')), 1.8);
    if (A.go4 && A.go4[1] >= 8 && Math.abs(A.go4[0] - LG.go4) >= 0.12) add('n', t('pGo4', o, `<b>${pct(A.go4[0])}</b>`, pct(LG.go4), A.go4[1], t(A.go4[0] > LG.go4 ? 'pGoHi' : 'pGoLo')), 1.6);
    const cv = TAC.cov && TAC.cov.def ? TAC.cov.def[dTeam] : null, co = TAC.cov && TAC.cov.off ? TAC.cov.off[o] : null;
    if (cv && co && cv.same_coach && (cv.man_rk <= 6 || cv.man_rk >= 27) && Math.abs(co.epa_man - co.epa_zone) >= 0.08) add('n', t('pCovMan', dTeam, pct(cv.man), cv.man_rk, o, e3(co.epa_man), e3(co.epa_zone)), 1.4);
    return out.sort((a, b) => b.wgt - a.wgt).slice(0, 10);
  }
  function tacticCard(g, i) {
    const o = g.sides[i].team, dTeam = g.sides[1 - i].team, O = tacT(o), Dd = tacT(dTeam), dp = depOf(g, i);
    if (!O || !Dd) return '';
    const A = O.off, DF = Dd.def, LG = TAC.lg, spr = i === 1 ? g.spread_home : -g.spread_home, hot = spr >= 3.5 ? 'lead' : spr <= -3.5 ? 'trail' : null;
    const sit = ['d1', 'd2l', 'd2s', 'd3s', 'd3m', 'd3l', 'rz', 'gl', 'lead', 'trail'].map((k) => { const [v, n] = A.sit[k], l = LG.sit[k][0]; if (v == null || n < 6) return '';
      return `<div class="sr ${k === hot ? 'hot' : ''}" data-tip="${esc(t('s_' + k))}\n${o} ${pct(v)} · n=${n}\nLG ${pct(l)}"><span>${t('s_' + k)}</span><div class="srt"><i style="width:${(v * 100).toFixed(1)}%"></i><em style="left:${(l * 100).toFixed(1)}%"></em></div><b class="${v - l > 0.06 ? 'up' : v - l < -0.06 ? 'dn' : ''}">${pct(v)}</b><span class="dim">${t('uRank', A.rk['sit_' + k] ?? '–')}</span></div>`; }).join('');
    const con = ['pa', 'motion', 'screen', 'rpo', 'gun', 'nohuddle', 'empty', 'first_read', 'oop'].map((k) => { const c = A.c[k]; if (c[0] == null) return ''; const de = DF.c[k] && ['pa', 'motion', 'screen'].includes(k) ? DF.c[k][1] : null, rk = DF.rk['epa_' + k];
      return `<tr><td>${t('c_' + k)}</td><td><b>${pct(c[0], c[0] < 0.2 ? 1 : 0)}</b> <span class="dim">${t('uRank', A.rk[k] ?? '–')}</span></td>${k === 'gun' ? `<td colspan="2" style="white-space:normal"><span class="dim">${t('cGunPass', pct(c[1]), pct(c[2]))}</span></td>` : `<td>${c[1] == null ? '' : `<span class="${c[1] > 0.1 ? 'up' : c[1] < -0.1 ? 'dn' : ''}">${e3(c[1])}</span>`}</td><td>${de == null ? '' : `<span class="${rk <= 8 ? 'up' : rk >= 25 ? 'dn' : ''}">${e3(de)}</span> <span class="dim">${t('uRank', rk)}</span>`}</td>`}</tr>`; }).join('');
    const gz = dp ? ['blitz', 'rush5', 'box8', 'light'].map((k) => gauge(k, dp[k], LG.dep[k], true)).join('') + gauge('box_avg', dp.box_avg, LG.dep.box_avg, false) : '';
    const dd = DF.dep, cv = TAC.cov && TAC.cov.def ? TAC.cov.def[dTeam] : null, co = TAC.cov && TAC.cov.off ? TAC.cov.off[o] : null;
    const shell = (s0) => s0.replace('COVER_', 'Cover ').replace('2_MAN', '2-Man').replace('_', ' ');
    const plan = gamePlan(g, i);
    return `<section class="card tac"><h3>${t('tbT', o)}<small>${t('tbS', o, dTeam, TAC.through_week)}</small></h3>
      <div class="tacg">
        <div class="tb"><h4>${t('tbPlan')}<small>${t('tbPlanS')}</small></h4><div class="notes">${plan.map((x) => `<div class="nt ${x.tone}"><i>${x.tone === 'p' ? '+' : x.tone === 'm' ? '−' : '·'}</i><span>${x.txt}</span></div>`).join('')}</div></div>
        <div class="tb"><h4>${t('tbDep', dTeam)}<small>${t('tbDepS', dTeam, o)}</small></h4><div class="gzs">${gz}</div>${tacWhatIf(g, i)}
          <div class="pad note">${t('dSit', dTeam, pct(dd.blitz_d12), pct(dd.blitz_d3s), pct(dd.blitz_d3l), pct(dd.blitz_rz))}<br>${t('dBox', dTeam, pct(dd.box8_uc), pct(dd.box8_gun))}
            ${cv ? `<br><span class="dim">${t('tbCov', TAC.cov.season)}</span><br>${t('covLine', dTeam, pct(cv.man), cv.man_rk, pct(cv.two_high), cv.two_high_rk, cv.shells.map((s0) => `${shell(s0[0])} ${pct(s0[1])}`).join(' · '), e3(cv.epa_man), e3(cv.epa_zone))}${co ? ' ' + t('covOff', o, e3(co.epa_man), e3(co.epa_zone)) : ''}${cv.same_coach ? '' : ' ' + t('covNew')}` : ''}</div></div>
        <div class="tb"><h4>${t('tbCall')}<small>${t('tbCallS')}</small></h4><div class="srs">${sit}</div></div>
        <div class="tb"><h4>${t('tbRun')}<small>${t('tbRunS', o, dTeam)}</small></h4><div class="pad">${runLanes(o, dTeam)}<div class="scale"><i style="background:var(--lo)"></i>${t('tougher')}<i style="background:var(--mid)"></i><i style="background:var(--hi)"></i>${t('softer')}</div></div>
          <h4 style="border-top:1px solid var(--line-2)">${t('tbCon')}<small>${t('tbConS', o, dTeam)}</small></h4><div class="tablebox"><table class="mini"><tr><th></th><th>${t('cUse')}</th><th>${t('cEpa')}</th><th>${t('cDefEpa', dTeam)}</th></tr>${con}</table></div></div>
      </div></section>`;
  }
  const TFK = ['blitz', 'box', 'lane', 'runshift', 'pa', 'screen', 'depth', 'pace', 'gl', 'script'];
  function tacDetail(p) {
    const Ly = TAC && TAC.layer; if (!p.tac || !Ly) return '';
    const gt = Ly.gate[p.pos] || { w: 0, n: 0, t: null }, rows = TFK.filter((k) => Ly.coef[p.pos + '_' + k] != null).map((k) => { const w = Ly.coef[p.pos + '_' + k], c = p.tac.c[k] || 0; return `<tr class="${w ? '' : 'off'}"><td>${t('tf_' + k)}</td><td>${sgp((p.pos === 'RB' && (k === 'gl' || k === 'script') ? -1 : 1) * p.tac.f[k], 1)}</td><td>${w ? '×' + w.toFixed(2) : '0'}</td><td class="${c > 0.04 ? 'up' : c < -0.04 ? 'dn' : 'dim'}">${w ? sg(c, 2) : '–'}</td></tr>`; }).join('');
    return `<section class="card"><h3>${t('tcT')}<small>${t('tcS')}</small></h3><div class="tablebox"><table class="mini tcd"><tr><th>${t('tcF')}</th><th>${t('tcV')}</th><th>${t('tcW')}</th><th>${t('tcC')}</th></tr>${rows}</table></div>
      <div class="pad note">${t('tcSum', sg(p.tac.raw, 2), p.pos, pct(gt.w || 0), sg(p.tac.adj, 2))} ${gt.w ? t('tcOn', p.pos, gt.before.toFixed(3), gt.after.toFixed(3), gt.n.toLocaleString(), sg(gt.t, 2)) : t('tcOff', p.pos, (gt.n || 0).toLocaleString(), gt.t == null ? '–' : sg(gt.t, 2))}</div></section>`;
  }
  function tacWhatIf(g, i) {
    const o = g.sides[i].team, dp = depOf(g, i); if (!dp || !TAC.sp || !TAC.sp[o]) return '';
    const key = g.id + '|' + i, x = S.tx[key] || {}, r = tacRatios(g, i, x), s0 = g.sides[i], v = view2(g, i);
    const sl = (k, lab, base, max) => { const val = Math.round((x[k] ?? base) * 100); return `<label class="field"><span>${lab} <output>${val}%</output><em class="dim">${t('txBase', pct(base))}</em></span><input type="range" class="txS" data-k="${k}" data-key="${key}" min="0" max="${max}" step="1" value="${val}"></label>`; };
    const chip = (val, lab) => `<button type="button" data-txs="${val}" data-key="${key}" aria-pressed="${(x.script || '') === val}">${lab}</button>`;
    return `<div class="txw ${S.tx[key] ? 'on' : ''}"><h4>${t('txT')}<small>${t('txS', o)}</small></h4><div class="wxc txc">${sl('blitz', t('txBlitz'), dp.blitz.pred, 65)}${sl('light', t('txLight'), dp.light.pred, 85)}${sl('box8', t('txBox8'), dp.box8.pred, 60)}
      <div class="field"><span>${t('txScript')}</span><div class="chips">${chip('', t('txExp'))}${chip('lead', t('txLead'))}${chip('trail', t('txTrail'))}</div></div>
      <div><button type="button" class="btn alt" data-txr="${key}" ${S.tx[key] ? '' : 'disabled'}>${t('reset')}</button></div></div>
      <div class="pad note" style="padding-top:0">${t('txEff', o, `<b>${sgp(r.rypt - 1, 1)}</b>`, `<b>${sgp(r.rypc - 1, 1)}</b>`, `<b>${sg(v.runs - s0.runs, 1)}</b>`, `<b>${sg(v.db - s0.db, 1)}</b>`)}</div></div>`;
  }
  function tacLayerAudit() {
    const Ly = TAC && TAC.layer; if (!Ly) return '';
    const P = ['QB', 'RB', 'WR', 'TE'], rows = P.map((k) => { const gt = Ly.gate[k]; if (!gt) return ''; return `<tr class="static"><td>${posChip(k)}</td><td class="n dim">${gt.n.toLocaleString()}</td><td class="n">${gt.before == null ? '–' : gt.before.toFixed(3)}</td><td class="n">${gt.after == null ? '–' : gt.after.toFixed(3)}</td><td class="n ${gt.t > 0 ? 'up' : 'dn'}">${sg(gt.t, 2)}</td><td class="n"><b>${pct(gt.w)}</b></td></tr>`; }).join('');
    const coef = TFK.map((k) => `<tr class="static"><td>${t('tf_' + k)}</td>${P.map((q) => { const w = Ly.coef[q + '_' + k]; return `<td class="n ${w ? '' : 'dim'}">${w == null ? '' : w ? '×' + w.toFixed(2) : '0'}</td>`; }).join('')}</tr>`).join('');
    return `<section class="card"><h3>${t('tlT')}<small>${t('tlS')}</small></h3><div class="tablebox"><table class="grid"><thead><tr><th>${t('tlPos')}</th><th class="n">${t('tlN')}</th><th class="n">${t('tlB')}</th><th class="n">${t('tlA')}</th><th class="n">${t('tlTt')}</th><th class="n">${t('tlW')}</th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="pad dim" style="padding-bottom:0">${t('tlCoef')}</div><div class="tablebox"><table class="grid"><thead><tr><th>${t('tcF')}</th>${P.map((q) => `<th class="n">${q}</th>`).join('')}</tr></thead><tbody>${coef}</tbody></table></div>
      <div class="pad note">${t('tlNote', (Ly.n || 0).toLocaleString(), Ly.mae_before == null ? '–' : Ly.mae_before.toFixed(3), Ly.mae_after == null ? '–' : Ly.mae_after.toFixed(3), P.filter((k) => Ly.gate[k] && Ly.gate[k].w > 0).map((k) => `${k} ${pct(Ly.gate[k].w)}`).join(' · ') || '–', P.filter((k) => !Ly.gate[k] || !(Ly.gate[k].w > 0)).join(' · ') || '–')}</div></section>`;
  }
  function tacAudit() {
    if (!TAC || !TAC.audit || !Object.keys(TAC.audit).length) return '';
    const rows = Object.entries(TAC.audit).map(([k, a]) => { const pc = k !== 'box_avg', fm = (v) => (pc ? (v * 100).toFixed(1) + ' pp' : v.toFixed(3)); return `<tr class="static"><td><b>${t('d_' + k)}</b></td><td class="n dim">${a.n}</td><td class="n">${fm(a.league)}</td><td class="n">${fm(a.def_only)} <span class="dim">${sgp(a.def_only / a.league - 1, 1)}</span></td><td class="n"><b>${fm(a.two_way)}</b> <span class="dim">${sgp(a.two_way / a.league - 1, 1)}</span></td></tr>`; }).join('');
    return `<section class="card"><h3>${t('taT')}<small>${t('taS')}</small></h3><div class="tablebox"><table class="grid"><thead><tr><th>${t('taM')}</th><th class="n">${t('taN')}</th><th class="n">${t('taL')}</th><th class="n">${t('taD')}</th><th class="n">${t('taTw')}</th></tr></thead><tbody>${rows}</tbody></table></div><div class="pad note">${t('taNote')}</div></section>`;
  }
  function tacScout(p, g) {
    const out = []; if (!TAC || !g) return out;
    const i = g.away === p.team ? 0 : 1, O = tacT(p.team), Dd = tacT(p.opp), dp = depOf(g, i); if (!O || !Dd) return out;
    const A = O.off, DF = Dd.def, LG = TAC.lg;
    if (p.pos === 'QB' && dp && A.vs.epa_blitz[1] >= 30) { const df = A.vs.epa_blitz[0] - A.vs.epa_noblitz[0], hi = dp.blitz.pred - LG.dep.blitz; out.push({ tone: hi > 0.03 ? (df > 0.06 ? 'p' : df < -0.06 ? 'm' : 'n') : 'n', txt: t('sTacBlitz', p.opp, `<b>${pct(dp.blitz.pred)}</b>`, pct(LG.dep.blitz), e3(A.vs.epa_blitz[0]), e3(A.vs.epa_noblitz[0])) }); }
    if (p.pos === 'RB' && dp) {
      out.push({ tone: dp.light.pred - LG.dep.light > 0.05 ? 'p' : dp.box8.pred - LG.dep.box8 > 0.03 ? 'm' : 'n', txt: t('sTacBox', p.opp, `<b>${pct(dp.light.pred)}</b>`, pct(dp.box8.pred), pct(LG.dep.light), pct(LG.dep.box8), f1(A.vs.ypc_light[0]), A.vs.ypc_box8[1] >= 5 ? f1(A.vs.ypc_box8[0]) : '–') });
      const K = ['LE', 'LT', 'LG', 'MD', 'RG', 'RT', 'RE'], top = K.slice().sort((a, b) => (A.gaps[b][0] || 0) - (A.gaps[a][0] || 0))[0], rk = DF.rk['gap_' + top];
      out.push({ tone: rk <= 10 ? 'p' : rk >= 23 ? 'm' : 'n', txt: t('sTacLane', p.team, t('g_' + top), pct(A.gaps[top][0]), p.opp, `<b>${f1(DF.gaps[top][1])}</b>`, ord(rk)) });
    }
    if (['RB', 'TE', 'WR'].includes(p.pos) && A.sit.gl[1] >= 12 && Math.abs(A.sit.gl[0] - LG.sit.gl[0]) >= 0.08) { const passy = A.sit.gl[0] > LG.sit.gl[0]; out.push({ tone: (passy && p.pos !== 'RB') || (!passy && p.pos === 'RB') ? 'p' : 'm', txt: t('sTacGl', p.team, `<b>${pct(A.sit.gl[0])}</b>`, pct(LG.sit.gl[0])) }); }
    if (['QB', 'WR', 'TE'].includes(p.pos) && A.c.pa[0] != null && A.rk.pa <= 12 && (DF.rk.epa_pa <= 8 || DF.rk.epa_pa >= 25)) out.push({ tone: DF.rk.epa_pa <= 8 ? 'p' : 'm', txt: t('sTacPA', p.team, pct(A.c.pa[0]), A.rk.pa, p.opp, `<b>${e3(DF.c.pa[1])}</b>`, ord(DF.rk.epa_pa)) });
    return out;
  }

  /* ------------------------------------------------------------------ PLAYER SHEET */
  function renderSheet() {
    const el = $('#sheet'), p = PBY.get(S.sel);
    if (!p) { el.classList.remove('on'); $('#scrim').classList.remove('on'); el.setAttribute('aria-hidden', 'true'); return; }
    const g = GBY.get(p.game), v = view(p), pr = proj(p), dr = draws(p), act = dr.filter((x) => x != null), dnpShare = 1 - act.length / dr.length;
    const s = v.st, D = H.teams[p.opp] ? H.teams[p.opp].def : {}, DR = H.teams[p.opp] ? (H.teams[p.opp].def_rank || {}) : {};
    let statT = '';
    if (p.pos === 'QB') statT = `<tr><th></th><th>${t('att')}</th><th>${t('cmp')}</th><th>${t('yds')}</th><th>${t('td')}</th><th>${t('int')}</th></tr><tr><td>${S.lang === 'zh' ? '传球' : 'Passing'}</td><td>${f1(s.pa)}</td><td>${f1(s.pc)}</td><td>${f0(s.py)}</td><td>${f2(s.ptd)}</td><td>${f2(s.int)}</td></tr><tr><td>${S.lang === 'zh' ? '冲球' : 'Rushing'}</td><td>${f1(s.ra)}</td><td></td><td>${f0(s.ry)}</td><td>${f2(s.rtd)}</td><td></td></tr>`;
    else if (p.pos === 'K') statT = `<tr><th></th><th>${t('fgm')}</th><th>${t('fga')}</th><th>${t('xpm')}</th><th>${t('dist2')}</th></tr><tr><td>${S.lang === 'zh' ? '踢球' : 'Kicking'}</td><td>${f2(s.fgm)}</td><td>${f2(s.fga)}</td><td>${f2(s.xpm)}</td><td>${f1(s.dist)}</td></tr>`;
    else if (p.pos === 'DST') statT = `<tr><th></th><th>${t('sk')}</th><th>${t('int')}</th><th>${t('fr')}</th><th>${t('td')}</th><th>${t('pa')}</th></tr><tr><td>${S.lang === 'zh' ? '防守' : 'Defense'}</td><td>${f1(s.sk)}</td><td>${f2(s.int)}</td><td>${f2(s.fr)}</td><td>${f2(s.td)}</td><td>${f1(s.pa)}</td></tr>`;
    else statT = `<tr><th></th><th>${t('tgt')}/${t('car')}</th><th>${t('rec')}</th><th>${t('yds')}</th><th>${t('td')}</th></tr><tr><td>${S.lang === 'zh' ? '接球' : 'Receiving'}</td><td>${f1(s.tg)}</td><td>${f1(s.rec)}</td><td>${f0(s.rcy)}</td><td>${f2(s.rctd)}</td></tr><tr><td>${S.lang === 'zh' ? '冲球' : 'Rushing'}</td><td>${f1(s.ra)}</td><td></td><td>${f0(s.ry)}</td><td>${f2(s.rtd)}</td></tr>`;

    let why = '';
    if (p.why) {
      const items = [['fMarket', p.why.market], ['fDefense', p.why.defense], ['fTilt', p.why.tilt], ['fWeather', p.why.weather], ['fAbs', p.why.absences]];
      if (p.why.consensus != null && p.cons) items.push(['fCons', p.why.consensus]);
      if (p.ecr && p.ecr.ok && p.why.crowd != null) items.push(['fCrowd', p.why.crowd]);
      if (espnLive() && p.espn && p.espn.ok && p.why.espn != null && espnOn().includes(p.pos)) items.push(['fEspn', p.why.espn]);
      if (p.tac) items.push(['fTac', p.why.tactics || 0]);
      if (p.fl) items.push(['fLab', p.why.factors || 0]);
      const span = Math.max(1.5, ...items.map((x) => Math.abs(x[1])));
      why = `<section class="card"><h3>${t('why')}<small>${t('whyS')}</small></h3><div style="padding:8px 0">${items.map(([k, val]) => {
        const w = Math.abs(val) / span * 50;
        return `<div class="imp"><span>${t(k)}</span><div class="track"><span class="fill ${val < 0 ? 'neg' : ''}" style="${val < 0 ? `right:50%;width:${w}%` : `left:50%;width:${w}%`}"></span></div><b class="${val > 0.05 ? 'up' : val < -0.05 ? 'dn' : 'dim'}">${sg(val, 2)}</b></div>`;
      }).join('')}</div></section>`;
    }
    let mt = '';
    if (['WR', 'TE', 'RB'].includes(p.pos) && p.use && D.cell_WR != null) {
      const cell = (lab, a, use, on) => { const h = heat(a, 0.25); return `<div class="cell ${h.dark ? 'on-dark' : ''}" style="background:${h.bg};${on === false ? 'opacity:.45' : ''}" data-tip="${esc(lab)}\n${t('defAllow', sgp(Math.exp(a) - 1))}${use != null ? '\n' + t('useShare', Math.round(use * 100)) : ''}">${lab}<b>${sgp(Math.exp(a) - 1)}</b>${use != null ? `<span>${Math.round(use * 100)}%</span>` : ''}</div>`; };
      const dl = ['depthBL', 'depthSH', 'depthMD', 'depthDP'], dk = ['bl', 'sh', 'md', 'dp'], sl = ['left', 'middle', 'right'];
      const tb = H.model.tilt[String(H.meta.season)] || {};
      const dv = dvp(p);
      mt = `<section class="card"><h3>${t('matchup')} · ${p.opp}<small>${t('matchupS')}</small></h3><div class="pad" style="display:grid;gap:10px">
        <div><div class="note" style="margin-bottom:4px">${t('posGroup')}</div><div class="cells" style="grid-template-columns:repeat(3,1fr)">${['WR', 'TE', 'RB'].map((k) => cell(k, D['cell_' + k], null, k === p.pos)).join('')}</div></div>
        ${zoneField(D, p)}
        <div class="scale"><i style="background:var(--lo)"></i>${t('tougher')}<i style="background:var(--mid)"></i><i style="background:var(--hi)"></i>${t('softer')}</div>
        ${dv ? `<div class="note">${t('vsTip', p.opp, p.pos, sg(dv.over), dv.n, ord(dv.rank))}</div>` : ''}
        <div class="note">${t('tiltW', f2(tb.pos), f2(tb.depth), f2(tb.loc))}</div></div></section>`;
    } else if (p.pos === 'QB' && D.blitz != null) {
      const sd = sideOf(p);
      mt = `<section class="card"><h3>${t('matchup')} · ${p.opp}</h3><table class="mini"><tr><th></th><th>${p.opp}</th><th>${S.lang === 'zh' ? '联盟排名' : 'Rank'}</th></tr>
        <tr><td>${t('cBlitz')}</td><td>${pct(D.blitz)}</td><td>${DR.blitz}</td></tr><tr><td>${t('cPress')}</td><td>${pct(D.pressure)}</td><td>${DR.pressure}</td></tr>
        <tr><td>${t('cYpt')} ${S.lang === 'zh' ? '相对预期' : 'vs exp'}</td><td>${sgp(D.adj_ypt - 1, 1)}</td><td>${DR.adj_ypt}</td></tr>
        <tr><td>${t('cSack')} ${S.lang === 'zh' ? '相对预期' : 'vs exp'}</td><td>${sgp(D.adj_sack - 1)}</td><td>${DR.adj_sack}</td></tr>
        <tr><td>${t('cInt')} ${S.lang === 'zh' ? '相对预期' : 'vs exp'}</td><td>${sgp(D.adj_int - 1)}</td><td>${DR.adj_int}</td></tr></table>
        <div class="pad note">${sd && sd.qb_n >= 150 ? t('nBlitzQb', esc(p.name), sg(sd.qb_blitz_delta, 2)) : t('nBlitzQbNA', esc(p.name))}</div></section>`;
    }
    let use = '';
    if (p.use) {
      const u = p.use;
      use = `<section class="card"><h3>${t('usage')}</h3><table class="mini"><tr><th></th><th>${t('now')}</th><th>${t('recentS')}</th><th>${t('longS')}</th></tr>
        ${p.pos !== 'QB' ? `<tr><td>${t('tsh')}</td><td><b>${pct(u.tsh, 1)}</b></td><td>${pct(u.tsh_s, 1)}</td><td>${pct(u.tsh_l, 1)}</td></tr>` : ''}
        <tr><td>${t('csh')}</td><td><b>${pct(u.csh, 1)}</b></td><td>${pct(u.csh_s, 1)}</td><td>${pct(u.csh_l, 1)}</td></tr>
        <tr><td>${t('snap')}</td><td></td><td>${pct(u.snap_s)}</td><td>${pct(u.snap_l)}</td></tr></table>
        <table class="mini" style="border-top:1px solid var(--line)"><tr><th></th><th>${t('adot')}</th><th>${t('rz')}</th><th>${t('ez')}</th><th>${t('gl')}</th><th>${t('skill')}</th></tr>
        <tr><td></td><td>${p.pos === 'QB' ? '–' : f1(u.adot)}</td><td>${f1((u.rz_tg_pg || 0) + (u.rz_car_pg || 0))}</td><td>${f2(u.ez_pg)}</td><td>${f2(u.gl_pg)}</td><td>${p.pos === 'RB' ? sgp(u.sk_ypc - 1) : p.pos === 'QB' ? '–' : sgp(u.sk_ypt - 1)}</td></tr></table></section>`;
    }
    const log = p.log && p.log.length ? `<section class="card"><h3>${t('recent')}${p.avg ? `<small>${t('seasonAvg', f1(p.avg[S.fmt]), p.avg.g)}</small>` : ''}</h3><div class="tablebox"><table class="mini">
      <tr><th>${t('wk')}</th><th>${t('opp')}</th><th>${FMT[S.fmt]}</th>${p.pos === 'QB' ? `<th>${t('yds')}</th>` : `<th>${t('tgt')}</th><th>${t('rec')}</th><th>${t('yds')}</th>`}<th>${t('car')}</th><th>${S.lang === 'zh' ? '冲码' : 'Ru'}</th><th>${t('td')}</th><th>${t('snap')}</th></tr>
      ${p.log.slice().reverse().map((r) => `<tr><td>${r.w}</td><td>${r.opp}</td><td><b>${f1(S.fmt === 'ppr' ? r.ppr : S.fmt === 'std' ? r.std : (r.ppr + r.std) / 2)}</b></td>${p.pos === 'QB' ? `<td>${r.py}</td>` : `<td>${r.tg}</td><td>${r.rec}</td><td>${r.ry}</td>`}<td>${r.car}</td><td>${r.ru}</td><td>${r.td}</td><td>${r.snap == null ? '–' : pct(r.snap)}</td></tr>`).join('')}</table></div></section>` : '';
    const inR = (S.roster || []).includes(p.id);
    el.innerHTML = `<div class="sh-head" style="--a:${tc(p.team)[0]};--b:${tc(p.team)[1]}"><button type="button" class="x" id="sheetX" aria-label="${t('close')}">✕</button>
        <div class="shid">${avatar(p, 84)}<div><h2>${esc(p.name)}</h2><div class="sub">${posChip(p.pos)}<span>${p.team} ${p.home ? 'vs' : '@'} ${p.opp}</span>${badge(p.opp, 22)}${g ? `<span>${kick(g)}</span><span class="wxl">${wxIcon(g, 16)}${wxLabel(g)}</span>` : ''}${statusTag(p)}</div></div></div></div>
      <div class="sh-body">
        <div class="hero"><div class="big">${f1(pr)}<small>${t('projected')} · ${FMT[S.fmt]}</small></div>
          <div class="qrow">${[['q10', 'p10'], ['q25', 'p25'], ['q50', 'p50'], ['q75', 'p75'], ['q90', 'p90']].map(([q, l]) => `<div><b>${f1(quant(p, q))}</b><span>${t(l)}</span></div>`).join('')}</div></div>
        ${verdictStrip(p)}${likelyCard(p)}
        ${(() => { const sc = scout(p, g, dr); const ts = tacScout(p, g); sc.splice(Math.max(sc.length - 3, 0), 0, ...ts); return sc.length ? `<section class="card"><h3>${t('scT')}<small>${t('scS')}</small></h3><div class="notes">${sc.map((x) => `<div class="nt ${x.tone}"><i>${x.tone === 'p' ? '+' : x.tone === 'm' ? '−' : '·'}</i><span>${x.txt}</span></div>`).join('')}</div></section>` : ''; })()}
        ${compareCard(p)}${callsCard(p)}
        <section class="card"><h3>${t('dist')}<small>${t('distS', H.meta.sims.toLocaleString(), p.d.length)}</small></h3><div class="pad">${histogram(act, pr, dnpShare)}</div></section>
        ${oddsCard(p, dr)}
        <section class="card"><h3>${t('statline')}</h3><table class="mini">${statT}</table></section>
        ${why}${labDetail(p)}${tacDetail(p)}${mt}${use}${log}
        <div><button type="button" class="btn ${inR ? 'alt' : 'flag'}" id="rosterBtn">${inR ? t('remove') : t('addRoster')}</button></div>
      </div>`;
    el.classList.add('on'); $('#scrim').classList.add('on'); el.setAttribute('aria-hidden', 'false');
  }

  /* ------------------------------------------------------------------ MATCHUPS */
  function notes(g, i) {
    const o = g.sides[i], dTeam = g.sides[1 - i].team, T = H.teams[o.team] || {}, Dt = H.teams[dTeam] || {};
    const D = Dt.def || {}, DR = Dt.def_rank || {}, O = T.off || {}, OR = T.off_rank || {}, out = [];
    const add = (tone, txt, wgt) => out.push({ tone, txt, wgt });
    if (D.blitz != null) {
      const qb = o.qb_n >= 150 ? t('nBlitzQb', esc(o.qb), sg(o.qb_blitz_delta, 2)) : t('nBlitzQbNA', esc(o.qb));
      if (DR.blitz <= 6) add(o.qb_n >= 150 ? (o.qb_blitz_delta > 0.03 ? 'p' : o.qb_blitz_delta < -0.03 ? 'm' : 'n') : 'n', t('nBlitzHi', dTeam, pct(D.blitz), ord(DR.blitz)) + ' ' + qb, 3);
      else if (DR.blitz >= 27) add('n', t('nBlitzLo', dTeam, pct(D.blitz), ord(DR.blitz)) + ' ' + qb, 1.5);
    }
    if (D.proe != null && DR.proe <= 5) add('n', t('nFunnelP', dTeam, sgp(D.proe, 1), ord(DR.proe)), 2.5);
    else if (D.proe != null && DR.proe >= 28) add('n', t('nFunnelR', dTeam, pct(Math.abs(D.proe), 1)), 2.5);
    if (D.adj_ypt != null && DR.adj_ypt <= 6) add('p', t('nPassSoft', dTeam, sgp(D.adj_ypt - 1, 1)), 3);
    else if (D.adj_ypt != null && DR.adj_ypt >= 27) add('m', t('nPassTough', dTeam, sgp(D.adj_ypt - 1, 1)), 3);
    if (D.adj_ypc != null && DR.adj_ypc <= 6) add('p', t('nRunSoft', dTeam, sgp(D.adj_ypc - 1, 1), ord(DR.expl_run)), 3);
    else if (D.adj_ypc != null && DR.adj_ypc >= 27) add('m', t('nRunTough', dTeam, sgp(D.adj_ypc - 1, 1), pct(D.stuff)), 3);
    if (D.box8 != null && DR.box8 <= 5) add('n', t('nBox8', dTeam, pct(D.box8), ord(DR.box8), f1(D.ypc_box8)), 1.8);
    else if (D.box_light != null && DR.box_light <= 5) add('n', t('nBoxLt', dTeam, pct(D.box_light), ord(DR.box_light), f1(D.ypc_light)), 1.8);
    if (D.deep_rate != null && DR.deep_rate <= 6 && o.qb_adot >= 8) add('p', t('nDeep', dTeam, pct(D.deep_rate), ord(DR.deep_rate), esc(o.qb), f1(o.qb_adot)), 2);
    ['WR', 'TE', 'RB'].forEach((k) => {
      const f = D['funnel_' + k], dv = (H.dvp[dTeam] || {})[k];
      if (f != null && f - 1 > 0.07) add(dv && dv.shrunk < -0.3 ? 'n' : 'p', t('nPos', dTeam, k, sgp(f - 1), dv ? sg(dv.shrunk) : '–', dv ? ord(dv.rank) : '–'), 2 + (f - 1) * 10);
      else if (f != null && f - 1 < -0.08) add('m', t('nPosLo', dTeam, k, sgp(f - 1)), 2);
    });
    if (D.adj_press != null && D.adj_press - 1 > 0.08 && OR.press_allowed <= 10) add('m', t('nPress', dTeam, sgp(D.adj_press - 1), o.team, pct(O.press_allowed), ord(OR.press_allowed)), 2.8);
    const spr = i === 1 ? g.spread_home : -g.spread_home;
    if (spr >= 6.5) add('n', t('nScriptF', o.team, spr.toFixed(1), pct(view2(g, i).pass_rate, 1)), 2);
    else if (spr <= -6.5) add('n', t('nScriptD', o.team, Math.abs(spr).toFixed(1), pct(view2(g, i).pass_rate, 1)), 2);
    if (O.pa_rate != null && (OR.pa_rate <= 4 || OR.motion <= 4)) add('n', t('nPA', o.team, pct(O.pa_rate), ord(OR.pa_rate), pct(O.motion)), 1.2);
    const w = curWx(g);
    if (!isIndoor(g) && (w.wind >= 13 || w.temp <= 32 || w.precip)) add('m', t('nWx', f0(w.wind), f0(w.temp), w.precip ? (S.lang === 'zh' ? '、有降水' : ', wet') : '', sgp(wmult('ypt', w) - 1, 1), sgp(wmult('db_share', w) - 1, 1)), 3.2);
    return out.sort((a, b) => b.wgt - a.wgt).slice(0, 10);
  }
  /* team numbers under the active weather */
  function view2(g, i) {
    const s = g.sides[i], r = ratios(g, s);
    if (!r) return s;
    const db = r.db2, runs = r.runs2;
    return { ...s, db, runs, plays: db + runs, pass_rate: db / (db + runs), ypt: s.ypt * r.rypt, cr: s.cr * r.rcr, pass_yds: s.pass_yds * r.rdb * r.rypt, rush_yds: s.rush_yds * r.rr * r.rypc };
  }
  function renderMatchups() {
    const g = GBY.get(S.mu) || H.games[0]; S.mu = g.id;
    const a = view2(g, 0), h = view2(g, 1), w = curWx(g), ind = isIndoor(g);
    const src = S.wx[g.id] ? (S.wx[g.id].live ? t('srcL') : t('srcU')) : ({ forecast: t('srcF'), climatology: t('srcC', '≥3'), indoor: t('srcI') }[g.wx.source] || g.wx.source);
    const row = (lab, x, y) => `<div class="l">${x}</div><div class="c">${lab}</div><div class="r">${y}</div>`;
    const tops = H.players.filter((p) => p.game === g.id && p.pos !== 'K' && p.pos !== 'DST').sort((x, y) => proj(y) - proj(x)).slice(0, 12);
    const noteCard = (i) => { const n = notes(g, i); return `<section class="card"><h3>${t('whenBall', g.sides[i].team, g.sides[1 - i].team)}<small>QB ${esc(g.sides[i].qb || '')}</small></h3><div class="notes">${n.length ? n.map((x) => `<div class="nt ${x.tone}"><i>${x.tone === 'p' ? '+' : x.tone === 'm' ? '−' : '·'}</i><span>${x.txt}</span></div>`).join('') : `<div class="nt"><i>·</i><span class="dim">${t('noNotes')}</span></div>`}</div></section>`; };
    const hw = g.home_win;
    app.innerHTML = `
      ${pageHero(t('muT'), t('muP'))}
      <div class="mu"><div class="glist" data-keep="glist">${H.games.map((x) => gameTile(x, x.id === g.id)).join('')}</div>
      <div class="stack">
        <section class="card scorecard" style="--a:${tc(g.away)[0]};--h:${tc(g.home)[0]}"><div class="score">
          <div class="tm">${badge(g.away, 72)}<span class="abbr">${g.away}</span><span class="pts">${f1(a.implied)}</span><span class="note">${esc(a.qb || '')} · ${esc(a.coach || '')}</span></div>
          <div class="mid"><span>${kick(g)}</span><b style="color:var(--ink)">${lineLabel(g)} · O/U ${f1(g.total)}</b>
            ${hw != null ? `<div class="winbar" data-tip="${g.away} ${pct(1 - hw)} · ${g.home} ${pct(hw)}"><i class="${hw < 0.5 ? 'f' : ''}" style="flex:${1 - hw}"></i><i class="${hw >= 0.5 ? 'f' : ''}" style="flex:${hw}"></i></div><span>${t('homeWin')} ${pct(hw)}</span>` : ''}
            <span>${esc(g.stadium)} · ${g.roof}${g.div ? (S.lang === 'zh' ? ' · 同区' : ' · division') : ''}</span></div>
          <div class="tm r">${badge(g.home, 72)}<span class="abbr">${g.home}</span><span class="pts">${f1(h.implied)}</span><span class="note">${esc(h.qb || '')} · ${esc(h.coach || '')}</span></div></div>
          <div class="cmp">${row(t('cmpSim'), a.pts ? `${f0(a.pts.q10)}–${f0(a.pts.q90)}` : '–', h.pts ? `${f0(h.pts.q10)}–${f0(h.pts.q90)}` : '–')}
            ${row(t('cmpPlays'), f1(a.plays), f1(h.plays))}${row(t('cmpPass'), pct(a.pass_rate, 1), pct(h.pass_rate, 1))}
            ${row(t('cmpDb'), f1(a.db), f1(h.db))}${row(t('cmpRun'), f1(a.runs), f1(h.runs))}
            ${row(t('cmpPy'), f0(a.pass_yds), f0(h.pass_yds))}${row(t('cmpRy'), f0(a.rush_yds), f0(h.rush_yds))}
            ${row(t('cmpYpt'), f2(a.ypt), f2(h.ypt))}${row(t('cmpYpc'), f2(a.ypc), f2(h.ypc))}
            ${row(t('cmpTd'), f2(a.td), f2(h.td))}${row(t('cmpSack'), pct(a.sack_rate, 1), pct(h.sack_rate, 1))}</div></section>
        <section class="card"><h3><span class="wxh">${wxIcon(g, 30)}${t('wxT')} · ${src}</span><small>${t('wxS')}</small></h3>
          ${ind ? `<div class="pad note">${t('indoor')}</div>` : `<div class="wxc">
            <label class="field"><span>${t('temp')} <output>${f0(w.temp)}</output></span><input type="range" id="wxTemp" min="-5" max="100" step="1" value="${f0(w.temp)}"></label>
            <label class="field"><span>${t('wind')} <output>${f0(w.wind)}</output></span><input type="range" id="wxWind" min="0" max="35" step="1" value="${f0(w.wind)}"></label>
            <div class="field"><span>${t('precip')}</span><div class="chips"><button type="button" data-precip="0" aria-pressed="${!w.precip}">${t('dry')}</button><button type="button" data-precip="1" aria-pressed="${!!w.precip}">${t('wet')}</button></div></div>
            <div style="display:flex;gap:6px;flex-wrap:wrap"><button type="button" class="btn alt" id="wxReset" ${S.wx[g.id] ? '' : 'disabled'}>${t('reset')}</button><button type="button" class="btn alt" id="wxLive">${t('live')}</button></div></div>
          <div class="pad note" id="wxMsg" style="padding-top:0">${t('wxEff', `<b>${sgp(wmult('ypt', w) - 1, 1)}</b>`, `<b>${sgp(wmult('cr', w) - 1, 1)}</b>`, `<b>${sgp(wmult('db_share', w) - 1, 1)}</b>`)}</div>`}</section>
        ${TAC ? tacticCard(g, 0) + tacticCard(g, 1) : ''}
        <div class="two">${unitCard(g, 0)}${unitCard(g, 1)}</div>
        <div class="two">${noteCard(0)}${noteCard(1)}</div>
        ${B ? (() => { const cb = callsBlock(H.players.filter((p) => p.game === g.id && ['QB', 'RB', 'WR', 'TE'].includes(p.pos)), 3); return cb ? `<section class="card"><h3>${t('muCalls')}<small>${t(H.calls ? 'callsS2' : 'callsS')}</small></h3>${cb}</section>` : ''; })() : ''}
        <section class="card"><h3>${t('topPlays')}</h3><div class="tablebox"><table class="grid roomy"><tbody>${tops.map((p, i) => `<tr data-pid="${p.id}"><td class="rk">${i + 1}</td><td class="who">${who(p, p.team)}</td><td class="proj n"><b>${f1(proj(p))}</b></td><td>${ruler(p, 40)}</td><td class="dim hide-s">${lineOf(p)}</td></tr>`).join('')}</tbody></table></div></section>
      </div></div>`;
  }

  /* ------------------------------------------------------------------ DEFENSES */
  const DCOLS = [
    ['gTend', [['blitz', 'cBlitz', 'pct', 'seq'], ['pressure', 'cPress', 'pct', 'seq'], ['box_avg', 'cBox', 'f2', 'seq'], ['box8', 'cBox8', 'pct', 'seq'], ['box_light', 'cBoxL', 'pct', 'seq'], ['adot', 'cAdot', 'f1', 'seq'], ['deep_rate', 'cDeep', 'pct', 'seq']]],
    ['gAdj', [['adj_ypt', 'cYpt', 'rat', 'div'], ['adj_ypc', 'cYpc', 'rat', 'div'], ['adj_td', 'cTd', 'rat', 'div'], ['adj_sack', 'cSack', 'rat', 'divn'], ['adj_int', 'cInt', 'rat', 'divn']]],
    ['gFun', [['funnel_WR', 'WR', 'rat', 'div'], ['funnel_TE', 'TE', 'rat', 'div'], ['funnel_RB', 'RB', 'rat', 'div']]],
    ['gDvp', [['dvp_QB', 'QB', 'sg', 'dvp'], ['dvp_RB', 'RB', 'sg', 'dvp'], ['dvp_WR', 'WR', 'sg', 'dvp'], ['dvp_TE', 'TE', 'sg', 'dvp']]],
  ];
  function renderDefenses() {
    const teams = Object.keys(H.teams).filter((k) => H.teams[k].def && H.teams[k].def.blitz != null);
    const val = (tm, k) => (k.startsWith('dvp_') ? ((H.dvp[tm] || {})[k.slice(4)] || {}).shrunk : H.teams[tm].def[k]);
    const rank = (tm, k) => (k.startsWith('dvp_') ? ((H.dvp[tm] || {})[k.slice(4)] || {}).rank : (H.teams[tm].def_rank || {})[k]);
    const { k: sk, d: sd } = S.defSort;
    teams.sort((x, y) => (sk === 'team' ? x.localeCompare(y) * -sd : ((val(y, sk) ?? -9) - (val(x, sk) ?? -9)) * -sd));
    const fm = { pct: (v) => pct(v), f1, f2, rat: (v) => sgp(v - 1), sg: (v) => sg(v) };
    const head1 = DCOLS.map(([g, c]) => `<th class="grp" colspan="${c.length}">${t(g)}</th>`).join('');
    const head2 = DCOLS.flatMap(([, c]) => c).map(([k, l]) => `<th data-dsort="${k}" ${sk === k ? `aria-sort="${sd < 0 ? 'descending' : 'ascending'}"` : ''} style="cursor:pointer">${L.en[l] ? t(l) : l}</th>`).join('');
    const body = teams.map((tm) => `<tr class="static"><td><span class="tmc">${badge(tm, 26)}<b>${tm}</b></span></td>${DCOLS.flatMap(([, c]) => c).map(([k, l, f, kind]) => {
      const v = val(tm, k), r = rank(tm, k);
      if (v == null) return '<td class="h"><span class="dim">–</span></td>';
      const hc = kind === 'seq' ? seqHeat(r) : kind === 'dvp' ? heat(v, 2.2) : heat((kind === 'divn' ? -1 : 1) * Math.log(v), kind === 'divn' ? 0.35 : 0.14);
      return `<td class="h"><span style="background:${hc.bg};color:${hc.dark ? '#fff' : 'var(--ink)'}" data-tip="${tm} · ${L.en[l] ? t(l) : l}\n${t('rank', r)}">${fm[f](v)}</span></td>`;
    }).join('')}</tr>`).join('');
    app.innerHTML = `${pageHero(t('defT'), t('defP'))}
      <section class="card"><div class="tablebox" data-keep="def"><table class="grid heat"><thead><tr><th rowspan="2" data-dsort="team" style="cursor:pointer">${t('team')}</th>${head1}</tr><tr>${head2}</tr></thead><tbody>${body}</tbody></table></div>
        <div class="legend"><span class="scale"><i style="background:var(--seq-1)"></i><i style="background:var(--seq-2)"></i><i style="background:var(--seq-3)"></i><i style="background:var(--seq-4)"></i> ${t('gTend')}: ${t('scSeq')}</span>
          <span class="scale"><i style="background:var(--lo)"></i>${t('scLo')}<i style="background:var(--mid)"></i><i style="background:var(--hi)"></i>${t('scHi')}</span></div>
        <div class="pad note" style="border-top:1px solid var(--line-2)">${t('dvpNote')}</div></section>`;
  }

  /* ------------------------------------------------------------------ LINEUP */
  function exampleRoster() {
    const by = (pos) => H.players.filter((p) => p.pos === pos).sort((a, b) => b.proj.ppr - a.proj.ppr);
    const pick = (pos, idx) => idx.map((i) => by(pos)[i]).filter(Boolean).map((p) => p.id);
    return [...pick('QB', [7, 15]), ...pick('RB', [5, 14, 23, 31]), ...pick('WR', [4, 13, 22, 30, 41]), ...pick('TE', [4, 12]), ...pick('K', [3]), ...pick('DST', [5])];
  }
  const rosterIds = () => (S.roster || exampleRoster()).filter((id) => PBY.has(id));
  function score(p, mode) {
    const d = draws(p).map((x) => (x == null ? 0 : x));
    if (mode === 'floor') return qtile(d, 0.15);
    if (mode === 'ceil') return qtile(d, 0.85);
    return proj(p) * p.p_play;
  }
  function optimize(ids, mode) {
    const pool = ids.map((id) => PBY.get(id)).map((p) => ({ p, s: score(p, mode) })).sort((a, b) => b.s - a.s);
    const used = new Set(), starters = [];
    const take = (ok, label) => { const x = pool.find((c) => !used.has(c.p.id) && ok(c.p)); if (x) used.add(x.p.id); starters.push({ label, p: x ? x.p : null, s: x ? x.s : 0 }); };
    ['QB', 'RB', 'WR', 'TE'].forEach((pos) => { for (let i = 0; i < (S.slots[pos] || 0); i++) take((p) => p.pos === pos, pos); });
    for (let i = 0; i < (S.slots.FLEX || 0); i++) take((p) => ['RB', 'WR', 'TE'].includes(p.pos), 'FLEX');
    ['K', 'DST'].forEach((pos) => { for (let i = 0; i < (S.slots[pos] || 0); i++) take((p) => p.pos === pos, pos); });
    return { starters, bench: pool.filter((c) => !used.has(c.p.id)) };
  }
  function sumDraws(ps) {
    if (!ps.length) return [];
    const n = ps[0].d.length, tot = new Array(n).fill(0);
    ps.forEach((p) => { const d = draws(p); for (let i = 0; i < n; i++) tot[i] += d[i] == null ? 0 : d[i]; });
    return tot;
  }
  function h2hBlock() {
    const sk = H.players.filter((p) => p.pos === 'RB' || p.pos === 'WR').sort((a, b) => b.proj.ppr - a.proj.ppr);
    const ids = S.h2h && PBY.has(S.h2h[0]) && PBY.has(S.h2h[1]) ? S.h2h : [sk[11].id, sk[12].id];
    const A = PBY.get(ids[0]), B = PBY.get(ids[1]), da = draws(A), db = draws(B);
    let w = 0; for (let i = 0; i < da.length; i++) { const x = da[i] ?? 0, y = db[i] ?? 0; w += x > y ? 1 : x === y ? 0.5 : 0; }
    const pa = w / da.length;
    const sel = (id, k) => `<div class="sugg"><input class="h2hIn" data-k="${k}" id="h2h${k}" type="search" value="${esc(PBY.get(id).name)}" autocomplete="off" aria-label="${t('pick')}" style="width:100%;border:1px solid var(--line);background:var(--surface);padding:7px 9px;border-radius:3px"><ul hidden></ul></div>`;
    const side = (p, pr, cls) => `<div class="${cls}"><div class="pct ${pr >= 0.5 ? 'hl' : ''}" style="display:inline-block">${pct(pr)}</div><div style="margin-top:6px"><b>${esc(p.name)}</b></div><div class="note">${posChip(p.pos)} ${p.team} ${p.home ? 'vs' : '@'} ${p.opp} · ${f1(proj(p))} (${f1(quant(p, 'q10'))}–${f1(quant(p, 'q90'))})</div></div>`;
    return `<section class="card"><h3>${t('h2h')}<small>${t('h2hS')}</small></h3>
      <div class="pad" style="display:grid;grid-template-columns:1fr auto 1fr;gap:10px;align-items:center">${sel(ids[0], 0)}<span class="dim">${t('vs')}</span>${sel(ids[1], 1)}</div>
      <div class="h2h">${side(A, pa, '')}<span class="note" style="text-align:center">${t('beats')}</span>${side(B, 1 - pa, 'r')}</div></section>`;
  }
  function renderLineup() {
    const ids = rosterIds(), { starters, bench } = optimize(ids, S.mode), sp = starters.filter((x) => x.p).map((x) => x.p), tot = sumDraws(sp);
    const exp = sp.reduce((a, p) => a + proj(p) * p.p_play, 0);
    const slotCtl = ['QB', 'RB', 'WR', 'TE', 'FLEX', 'K', 'DST'].map((k) => `<label class="field" style="width:62px"><span>${k}</span><input type="number" min="0" max="4" data-slot="${k}" value="${S.slots[k]}" id="slot${k}"></label>`).join('');
    const modes = [['mean', 'mMean'], ['floor', 'mFloor'], ['ceil', 'mCeil']].map(([k, l]) => `<button type="button" data-mode="${k}" aria-pressed="${S.mode === k}">${t(l)}</button>`).join('');
    const rowS = (x) => `<div class="slot" ${x.p ? `data-pid="${x.p.id}" style="cursor:pointer"` : ''}><span class="lab">${x.label}</span>
      <span class="slotwho">${x.p ? `${avatar(x.p, 38)}<span><b>${esc(x.p.name)}</b> <span class="note">${x.p.team} ${x.p.home ? 'vs' : '@'} ${x.p.opp} · ${f1(quant(x.p, 'q10'))}–${f1(quant(x.p, 'q90'))}</span> ${statusTag(x.p)}</span>` : `<span class="dim">${t('empty')}</span>`}</span>
      <b class="v">${x.p ? f1(proj(x.p)) : ''}</b>${x.p ? `<button type="button" class="rm" data-rm="${x.p.id}" aria-label="${t('remove')}">✕</button>` : '<span></span>'}</div>`;
    app.innerHTML = `${pageHero(t('luT'), t('luP'))}
      <div class="lu"><div class="stack">
        <section class="card"><h3>${t('myRoster')}<small>${ids.length}</small></h3>
          ${S.roster ? '' : `<div class="pad note" style="border-bottom:1px solid var(--line-2)">${t('example')}</div>`}
          <div class="pad" style="display:grid;gap:12px">
            <div class="sugg"><label class="field"><span>${t('addRoster')}</span><input id="addIn" type="search" placeholder="${t('addPh')}" autocomplete="off"></label><ul hidden></ul></div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end">${slotCtl}</div>
            <div class="field"><span>${t('mode')}</span><div class="chips">${modes}</div></div>
            <div><button type="button" class="btn alt" id="clearBtn">${t('clear')}</button></div></div></section>
        ${h2hBlock()}</div>
      <div class="stack">
        <section class="card"><h3>${t('optimal')}<small>${FMT[S.fmt]}</small></h3>${starters.map(rowS).join('')}
          <div class="pad" style="display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap">
            <div><div class="note">${t('totalP')} · ${t('expTot')}</div><div style="font:800 46px/1.15 var(--display);margin-top:6px"><span class="hl">${f1(exp)}</span></div></div>
            <div class="qrow" style="flex:1;min-width:240px;grid-template-columns:repeat(3,1fr)"><div><b>${f1(qtile(tot, 0.1))}</b><span>${t('p10')}</span></div><div><b>${f1(qtile(tot, 0.5))}</b><span>${t('p50')}</span></div><div><b>${f1(qtile(tot, 0.9))}</b><span>${t('p90')}</span></div></div></div></section>
        <section class="card"><h3>${t('bench')}</h3>${bench.length ? bench.map((c) => rowS({ label: c.p.pos, p: c.p })).join('') : `<div class="pad dim">–</div>`}</section>
      </div></div>`;
  }
  function suggest(input) {
    const ul = input.closest('.sugg').querySelector('ul'), q = input.value.trim().toLowerCase();
    if (q.length < 2) { ul.hidden = true; return; }
    const hits = H.players.filter((p) => p.name.toLowerCase().includes(q) || p.team.toLowerCase() === q).sort((a, b) => b.proj.ppr - a.proj.ppr).slice(0, 10);
    ul.innerHTML = hits.map((p) => `<li data-add="${p.id}">${posChip(p.pos)}<span>${esc(p.name)}</span><span class="dim" style="margin-left:auto">${p.team} · ${f1(proj(p))}</span></li>`).join('');
    ul.hidden = !hits.length;
  }

  /* ------------------------------------------------------------------ MODEL */
  function renderModel() {
    const m = H.meta, A = H.accuracy, seasons = Object.keys(A.by_season[S.fmt]).map(Number), se = S.accSeason || seasons[seasons.length - 1];
    const tuned = (H.model.tuning ? seasons.filter((x) => x < m.season) : []).join(' / ') || '2024 / 2025';
    const rows = A.by_season[S.fmt][se];
    const accT = rows.map((r) => {
      const best = Math.min(r.ewm_mae, r.season_avg_mae, r.last4_mae), gain = 1 - r.model_mae / best;
      return `<tr class="static"><td>${r.pos === 'ALL' ? `<b>${t('all')}</b>` : posChip(r.pos)}</td><td class="n dim">${r.n.toLocaleString()}</td>
        <td class="n"><b class="${r.pos === 'ALL' ? 'hl' : ''}">${r.model_mae.toFixed(2)}</b></td><td class="n">${r.ewm_mae.toFixed(2)}</td><td class="n">${r.season_avg_mae.toFixed(2)}</td><td class="n">${r.last4_mae.toFixed(2)}</td>
        <td class="n ${gain > 0 ? 'up' : 'dn'}">${sgp(-gain, 1)}</td><td class="n">${r.model_r.toFixed(2)} <span class="dim">/ ${r.ewm_r.toFixed(2)}</span></td><td class="n dim">${sg(r.bias, 2)}</td></tr>`;
    }).join('');
    const cal = A.calibration.players, cp = cal[S.calPos] || Object.values(cal)[0];
    const lab = H.weather.lab, lk = S.lab, lc = lab[lk];
    const coefRows = ['ypt', 'cr', 'db_share', 'ypc', 'fg', 'mkt'].map((k) => {
      const c = lab[k], cell = (v) => `<td class="n">${sgp(c[v], 2)} <span class="dim">± ${(c[v + '_se'] * 100).toFixed(2)}</span></td>`;
      const used = k === 'mkt' ? '' : ['wind', 'cold', 'precip'].map((v) => (c[v + '_used'] ? '●' : '○')).join(' ');
      return `<tr class="static"><td>${t('lab_' + k)}</td>${cell('wind')}${cell('cold')}${cell('precip')}<td class="n dim" data-tip="● ${t('used')}\n○ ${t('notUsed')}">${used}</td></tr>`;
    }).join('');
    const tb = H.model.tilt[String(m.season)] || {};
    const tm = H.model.team_models, tmRows = Object.entries(tm).map(([k, v]) => `<tr class="static"><td><b>${k}</b></td><td class="n dim">${v.n.toLocaleString()}</td><td class="n">${v.r2.toFixed(2)}</td><td class="dim" style="white-space:normal">${Object.entries(v.beta).map(([f, b]) => `${f} ${sg(b, 3)}`).join(' · ')}</td></tr>`).join('');
    const weeks = [...new Set(H.track.map((r) => r[0]))].sort((a, b) => a - b), tw = S.trackWeek || weeks[weeks.length - 1], tq = S.trackQ.toLowerCase();
    const tr = H.track.filter((r) => (tq ? r[1].toLowerCase().includes(tq) : r[0] === tw)).sort((a, b) => (tq ? b[0] - a[0] : b[5] - a[5])).slice(0, 60);
    const tmae = tr.length ? tr.reduce((s, r) => s + Math.abs(r[5] - r[6]), 0) / tr.length : 0;
    app.innerHTML = `${pageHero(t('modelT'), t('modelP', tuned, m.season) + `<div class="pstats">${B ? `<span><b>${B.all.final.mae.toFixed(2)}</b>${t('kFinal', B.all.cons.mae.toFixed(2))}</span>` : ''}<span><b>${m.headline.mae.toFixed(2)}</b>${B ? t('bRaw') : 'Hashmark'} · ${t('mae')}</span><span><b>${m.headline.naive_mae.toFixed(2)}</b>${t('aEwm')}</span><span><b>${m.headline.r.toFixed(2)}</b>${t('aR')} (${m.headline.naive_r.toFixed(2)})</span><span><b>${m.headline.n.toLocaleString()}</b>${t('aN')}</span></div>`)}
      <div class="stack">
        ${reportBlock()}${anatomyBlock()}${benchBlock()}${labBlock()}${notebookBlock()}
        <section><div class="sec-t card" style="border-bottom:0">${t('layersT')}</div><div class="layers">${[1, 2, 3, 4, 5, 6, 7].concat(B && B.blend && B.blend.w != null ? [8] : []).concat(TAC && TAC.layer ? [9] : []).concat(H.lab ? [10] : []).map((i) => `<div class="layer" style="--i:${i}"><div class="no">${String(i).padStart(2, '0')}</div><h4>${t('l' + i)}</h4><p>${i === 10 ? t('l10p', H.lab.params.thr, H.lab.params.k) : i === 9 ? t('l9p', TAC.layer.cap[0]) : i === 8 ? t('l8p', B.blend.w.toFixed(2), B.blend.clip) + (B.crowd && B.crowd.pos ? ' ' + t('l8b', crowdOn().join(' / ') || '–') + ' ' + t(crowdMoved() ? 'l8bLive' : crowdThin() ? 'l8bThin' : 'l8bNone') : '') + (B.espn && B.espn.pos ? ' ' + (espnLive() ? (espnOn().length ? t('l8c', espnOn().join(' / '), espnMoved()) : '') : t('l8cS')) : '') : t('l' + i + 'p', m.sims.toLocaleString())}</p></div>`).join('')}</div></section>
        <section class="card"><h3>${t('accT')} · ${FMT[S.fmt]}<small>${t('accS')}</small></h3>
          <div class="bar"><div class="chips">${seasons.map((x) => `<button type="button" data-acc="${x}" aria-pressed="${x === se}">${x}</button>`).join('')}</div></div>
          <div class="tablebox"><table class="grid"><thead><tr><th>${t('aPos')}</th><th class="n">${t('aN')}</th><th class="n">${t('aModel')}</th><th class="n">${t('aEwm')}</th><th class="n">${t('aSeason')}</th><th class="n">${t('aLast4')}</th><th class="n">${t('aGain')}</th><th class="n">${t('aR')}</th><th class="n">${t('aBias')}</th></tr></thead><tbody>${accT}</tbody></table></div></section>
        <div class="g2">
          <section class="card"><h3>${t('weeklyT', m.season)}<small>${t('weeklyS')}</small></h3><div class="pad">${lineChart(A.weekly)}
            <div class="legend" style="border:0;padding:6px 0 0"><span><i class="sw" style="background:var(--s1)"></i>Hashmark</span><span><i class="sw" style="background:var(--s2)"></i>${t('naive')}</span></div></div></section>
          <section class="card"><h3>${t('calT')}<small>${m.season}</small></h3>
            <div class="bar"><div class="chips">${Object.keys(cal).map((k) => `<button type="button" data-cal="${k}" aria-pressed="${k === S.calPos}">${k}</button>`).join('')}</div>
              <span class="note grow">${t('cov')} <b style="color:var(--ink)">${pct(cp.cov80, 1)}</b> · ${t('below')} ${pct(cp.below_q10, 1)} · ${t('above')} ${pct(cp.above_q90, 1)} · n=${cp.n}</span></div>
            <div class="pad">${decileChart(cp.deciles)}<div class="note">${t('calS')}</div></div></section>
        </div>
        <div class="g2">
          <section class="card"><h3>${t('labT')}<small>${t('labS', lab.meta.seasons[0], lab.meta.seasons[1], lab.meta.team_games.toLocaleString())}</small></h3>
            <div class="bar"><div class="chips">${['ypt', 'cr', 'db_share', 'ypc', 'fg', 'mkt'].map((k) => `<button type="button" data-lab="${k}" aria-pressed="${k === lk}">${t('lab_' + k)}</button>`).join('')}</div></div>
            <div class="pad"><div class="note" style="margin-bottom:4px">${t('lab_' + lk)} · ${t('labY')} · ${t('wind')}</div>${doseChart(lc.by_wind)}</div></section>
          <section class="card"><h3>${t('coefT')}</h3><div class="tablebox"><table class="grid"><thead><tr><th></th><th class="n">${t('perMph')}</th><th class="n">${t('perDeg')}</th><th class="n">${t('wetGame')}</th><th class="n">${t('used')}</th></tr></thead><tbody>${coefRows}</tbody></table></div>
            <div class="pad note">${t('mktNote')}</div></section>
        </div>
        <div class="g2">
          <section class="card"><h3>${t('honestT')}</h3><div class="pad prose"><p>${t('honest1')}</p><p>${t('honest2', `${S.lang === 'zh' ? '位置' : 'position'} ${f2(tb.pos)} · ${S.lang === 'zh' ? '深度' : 'depth'} ${f2(tb.depth)} · ${S.lang === 'zh' ? '方向' : 'side'} ${f2(tb.loc)}`)}</p><p>${t('honest3')}</p><p>${t('honest4', m.headline.mae.toFixed(1))}</p></div></section>
          <section class="card"><h3>${t('ksT')}</h3><table class="mini"><tr><th></th><th>${t('aN')}</th><th>Hashmark</th><th>${t('aSeason')}</th><th>${t('aR')}</th></tr>
            <tr><td>${posChip('K')}</td><td>${A.kicker.n}</td><td><b>${A.kicker.model_mae.toFixed(2)}</b></td><td>${A.kicker.season_avg_mae.toFixed(2)}</td><td>${A.kicker.model_r.toFixed(2)} / ${A.kicker.season_avg_r.toFixed(2)}</td></tr>
            <tr><td>${posChip('DST')}</td><td>${A.dst.n}</td><td><b>${A.dst.model_mae.toFixed(2)}</b></td><td>${A.dst.season_avg_mae.toFixed(2)}</td><td>${A.dst.model_r.toFixed(2)} / ${A.dst.season_avg_r.toFixed(2)}</td></tr></table>
            <h3 style="border-top:1px solid var(--line)">${t('srcT')}</h3><div class="pad prose" style="font-size:13px"><p>${t('src1')}</p><p>${t('src2')}</p><p>${t('src3', m.seasons[0], m.seasons[1], m.plays.toLocaleString(), m.player_games.toLocaleString(), m.generated.replace('T', ' ').replace('Z', ''))}</p></div></section>
        </div>
        ${tacLayerAudit()}${tacAudit()}
        <section class="card"><h3>${t('trackT')}<small>${t('trackS', m.season)}</small></h3>
          <div class="bar"><div class="chips">${weeks.map((x) => `<button type="button" data-tw="${x}" aria-pressed="${!tq && x === tw}">${x}</button>`).join('')}</div>
            <label class="field" style="flex:1 1 180px"><span>${t('search')}</span><input id="trackQ" type="search" value="${esc(S.trackQ)}" autocomplete="off"></label>
            <span class="note">${t('mae')} <b style="color:var(--ink)">${tmae.toFixed(2)}</b> · n=${tr.length}</span></div>
          <div class="tablebox"><table class="grid"><thead><tr><th>${t('wk')}</th><th>${t('player')}</th><th class="n">${t('proj')}</th><th class="n">${t('actual')}</th><th class="n">${t('diff')}</th></tr></thead><tbody>
            ${tr.map((r) => `<tr class="static"><td class="rk">${r[0]}</td><td class="who"><span class="tmc">${badge(r[3], 24)}<b>${esc(r[1])}</b> <span class="dim">${posChip(r[2])} ${r[3]} · ${r[4]}</span></span></td><td class="n">${r[5].toFixed(1)}</td><td class="n"><b>${r[6].toFixed(1)}</b></td><td class="n ${r[6] - r[5] > 0 ? 'up' : 'dn'}">${sg(r[6] - r[5])}</td></tr>`).join('')}</tbody></table></div></section>
        <section class="card"><h3>${t('coefTeam')}</h3><div class="tablebox"><table class="grid"><thead><tr><th></th><th class="n">n</th><th class="n">R²</th><th>β</th></tr></thead><tbody>${tmRows}</tbody></table></div></section>
      </div>`;
  }

  /* ================================================================== our calls
     Lists that differ from the consensus on purpose, each with its own out-of-sample record. None of them moves the published number. */
  Object.assign(L.zh, {
    calls: '独立判断',
    cpT: '第 {0} 周 <mark>独立判断</mark>',
    cpP: '外部专家每周的预测大同小异。这一页只放我们和他们<b>不一样</b>的地方:四张榜单,每张都附自己的样本外战绩({0},共 {1} 周;每一周只用当时已经知道的数据)。没有证据的地方照实写“没有”。这些榜单都不改动公布的预测数字:它们回答的是“这个人会不会大幅偏离共识”,而不是“他的平均分是多少”。同一个名字出现在几张榜上不算互相印证:信心榜、点名和爆发候选大多来自同一个信号(模型高于共识),而这个信号已经在公布的数字里了。本周名单用的是周中的伤病标签和共识,历史战绩用的是开球前的最终数字,所以前向战绩把没出场的人算作没命中。全部按 PPR 计分。',
    cpNone: '这一次数据更新没有生成独立判断(流水线的这一步失败了,不影响预测本身)。',
    cpK1: '信心榜命中率 · 对照组 {0}', cpK2: '“点名”打出 15+ · 共识预计 {0} · 公布数字预计 {1}', cpK3: '推挤手冲球达阵 / 场次 · 共识预计 {0}', cpK4: '明星接球手“哑火”基准率',
    cpF1: '信心榜:有信号,但还不是独门本事', cpF1p: '每周两边各 10 个判断。{0} 个里命中 {1}(区间 {2}–{3}),对照组(同位置、同共识分档、同赛季)只有 {4};按判断方向平均多拿 {5} 分。但在唯一没参与调参的 {6} 赛季,优势只剩 {7} 个百分点(区间 {8} 到 {9},包含 0),看高一边与对照持平;同一年直接挑分歧最大的人命中 {10},信心榜 {11}。所以它是一份带理由的排序,不改数字。',
    cpF2: '极端的“哑火”大多是骰子', cpF2p: '明星接球手有 {0} 的场次拿不到共识一半的分数。拆开看:{1} 来自每个目标的效率,{2} 来自目标份额,只有 {3} 来自全队传球量。独立复核后,赛前信息只能解释约 2% 的哑火风险(AUC 0.553),所以只排序、不扣分。',
    cpF3: '专家确实低估的:推挤手', cpF3p: '非 QB 的指定推挤手(本赛季推挤过的)在 {0} 场里冲球达阵 {1} 次,共识只预计 {2} 次(p = {3});去掉引出这个问题的那一场,仍是 {4} 次对 {5} 次(p = {6},未校正;看过约 20 种切法,校正后约 {7})。但只有 {8} 的场次至少 1 次,单场 2 次约 1%;把它加进平均分反而更差(MAE {9} → {10})。所以单独列出,不改数字。',
    cpF4: '爆发:圈得出范围,点不出人', cpF4p: '共识 ≤ 8 分的球员每周约 {0} 人,只有 {1} 打出 15+。“点名”规则 {2} 次命中 {3} 次({4},区间 {5}–{6}),共识预计 {7} 次,公布的数字预计 {8} 次。这条规则是在很多种比较里挑出来的,校正后不显著,所以从 {9}起冻结、单独记账。到底是谁,任何排序都不比共识强。',
    clOurs: '我们', clCons: '共识',
    cvT: '信心榜', cvS: '信心 = 我们预计的偏离 ÷ 该位置正常的误差幅度 · 只看可首发的 {0} 人 · 每边 10 人',
    cvUp: '比共识高', cvDn: '比共识低', cvH1: '共识 → 我们', cvH2: '信心', cvH3: '为什么(我们 对 共识)', cvSide: '{0} 年命中 {1} · 对照 {2}',
    cvNote: '“我们”是共识加上预计的偏离,不是公布的数字;公布的数字仍是第 8 层的融合。理由里的数字是“我们的预测 对 共识的预测”,粗体是这一项折合的分数。标题旁是这一边在 {0} 年的命中率和对照组(同位置、同共识分档、同赛季、同方向的可首发球员)。名单规则从 {1}起冻结。',
    cvRecT: '信心榜的战绩', cvRecS: '{0} 个判断 · {1} 周里 {2} 周按判断方向是正收益', cvRH: '命中 · 基准 · 次数',
    cvRecNote: '三个赛季合计,判断比对照组多命中 {0} 个百分点(区间 {1} 到 {2})。但 2024–2025 也被用来调参;只看 {3} 年,多出 {4}(区间 {5} 到 {6},不显著):看高 {7} 对对照 {8},看低 {9} 对 {10}。同一年直接挑分歧最大的人命中 {11},信心榜 {12}:打分公式本身没有带来可测的增益。{3} 年 QB 看高 {13}(n {14})。“基准”是同方向随机球员的命中率(看低本来就更容易对:得分分布右偏)。冻结后的前向战绩:{15}。',
    cvFwd0: '还没有结果', cvFwd: '{0} 个判断命中 {1}', wkOne: '{0} 年第 {1} 周',
    cvLastT: '第 {0} 周的信心榜 · 结果', cvLastS: '命中 {0}/{1} · 赛前写下,不改',
    why_tgt: '目标 {0} 对 {1}', why_car: '冲球 {0} 对 {1}', why_rectd: '接球达阵 {0} 对 {1}', why_rushtd: '冲球达阵 {0} 对 {1}', why_ypt: '每目标 {0} 码 对 {1}', why_ypc: '每次冲球 {0} 码 对 {1}',
    why_passyd: '传球 {0} 码 对 {1}', why_passtd: '传球达阵 {0} 对 {1}', why_tsh: '近期目标份额 {0}(长期 {1})', why_snap: '近期上场 {0}(长期 {1})', why_csh: '近期冲球份额 {0}(长期 {1})',
    why_vac: '队友缺阵空出 {0} 目标份额', why_squeeze: '队友回归,份额被挤 {0}', why_vacc: '队友缺阵空出 {0} 冲球份额', why_tilt: '对位 {0}', why_gl: '门线冲球(长期){0}', why_ez: '端区目标(长期){0}', why_q: '出战成疑', why_new: '职业生涯不足 8 场',
    bkT: '爆发雷达', bkS: '共识 ≤ 8 分的 {0} 人里,谁最可能打出 15+',
    bkH1: 'P(15+)', bkH2: '共识隐含', bkH3: '倍数', bkH4: '线索',
    bkCall: '点名', bkCallTip: '模型比共识高 {0} 分以上,且共识在 {1}–{2} 分之间。\n历史:{3} 次里 {4} 次打出 15+;共识预计 {5} 次,公布的数字预计 {6} 次。规则已冻结,前向检验中。',
    bkCallH: '点名 · 我们自己的判断(规则已冻结,前向检验中)· 历史 {1}/{0} = {2},公布的数字预计 {3}', bkShortH: '候选名单 · 与共识同一水平的排序(校准后约 {0} 会打出 15+)',
    bkLow: '球队隐含分 < 18', bkMiss: '上一场缺阵', bkPp: '出战 {0}', bkTsh: '目标份额 {0}', bkSnap: '上场 {0}(4 场 {1})', bkVac: '空出 {0}',
    bkNote: '“共识隐含”是只用共识分数(和位置)估计的 15+ 概率;“倍数” = 我们 ÷ 共识隐含。候选名单是概率前 15 名和倍数前 5 名:它的命中率和直接按共识或公布的数字排序一样,不算我们的独家判断。橙色标签是反向或风险信号。',
    bkRecT: '爆发雷达的战绩', bkRecS: '基准率 {0} 人次 · 规则和排序为样本外 {1} 周',
    bkR1: '基准:{0} 人次里 {1} 次打出 15+({2},每周约 {3} 人)。共识 0–2 分的人几乎不会({4}),7–8 分的人约 {5}。',
    bkR2: '<b>“点名”规则</b>(模型比共识高 {0} 分以上、共识 {1}–{2} 分):{3} 次命中 {4} 次 = {5}(95% 区间 {6}–{7})。共识预计 {8} 次({9}),公布的数字预计 {10} 次({11})。按周重抽样的单侧 p:对共识 {12},对公布的数字 {13}。但这条规则是在约 100 种比较里挑出来的,校正后对共识约 0.13–0.19、对公布的数字约 0.46:还不能算证实。规则从 {14}起冻结,之后单独记账:{15}。分季:{16}。',
    bkR3: '反向信号 · 球队隐含分低于 18:{0} 次只有 {1} 次,共识预计 {2} 次(p = {3});但公布的数字预计 {4} 次(p = {5}):它已经被算进去了。',
    bkR5: '没有用的:排序本身。每周前 10 名命中 {0};按共识排序 {1},按公布的数字排序 {2};AUC {3} / {4} / {5}。目标份额、空中码数、红区机会在原始数据里都很强,但专家已经算进去了。把公布的数字往模型方向推也更差(见实验记录)。',
    bkFwd0: '还没有结果', bkFwd: '{0} 次里 {1} 次(共识预计 {2})',
    bkLastT: '第 {0} 周的爆发雷达 · 结果', bkLastS: '{0} 人里 {1} 人打出 15+ · 点名的 {2} 人中 {3} 人',
    roT: '特殊得分角色', roS: '推挤手、会推挤的首发 QB、门线跑卫 · 本周冲球达阵期望(假设他出战)',
    roSneak: '指定推挤手(非 QB · 本赛季推挤过)', roBqb: '替补 QB 推挤手 · 不在任何预测里(他不首发,所以投影和共识都给 0)', roNoProj: '不首发', roQb: '会推挤的首发 QB', roGl: '门线跑卫 · 球队 1 码线冲球份额 ≥ 30%',
    roH1: '冲球达阵 · 我们', roH2: '模型', roH3: '共识', roH4: '推挤份额', roH5: '1 码线份额', roH6: '出战',
    roRecT: '这些角色的战绩', roRecS: '{0} · 实际冲球达阵 对 各方预计',
    roR: '{0}:{1} 场里实际 <b>{2}</b> 次({6} 场至少 1 次)· 我们预计 {3} · 模型 {4} · 共识 {5}',
    roEx: '去掉引出这个问题的那一场(第 13 周 Barner):{0} 场 {1} 次 · 我们预计 {2}(p = {3})· 模型 {4}(p = {5})· 共识 {6}(p = {7},未校正)。专家确实低估;我们的模型是否比专家更准,证据还不够。',
    roRs: '推挤手', roRq: '推挤 QB', roRg: '门线跑卫', roRb: '替补 QB 推挤手',
    roBqbNote: '替补 QB 推挤手的样本几乎只有一个人:{0}。规则(本赛季以替补身份推挤 ≥ 2 次、占球队同期推挤 ≥ 40%)是看过他之后写的,所以只作提醒,不算验证过的规律;没出场的比赛按 0 计。',
    roFact: '从 1 码线:QB 推挤的达阵率 {0}(n {1}),非 QB 推挤 {2}(n {3}),其他冲球 {4}(n {5})。2022 年以来识别出 {6} 次推挤(QB {7} 次,非 QB {8} 次);识别规则与 FTN 人工标注对照,精确率 {9}、召回率 {10};只看非 QB 推挤是 {11} / {12}。',
    roPers: '角色有多稳:一名非 QB 球员拿下球队最近 5 次推挤中的 k 次,下一次还是他的概率是 {0}。',
    roNote: '为什么不加进数字:把差额加到这 {0} 场的公布分数上,MAE {1} → {2}、偏差 {3} → {4}。这些 TE 的其余部分本来就被高估,而 6 分一次的达阵大多数周不会发生。',
    rkT: '明星接球手的“哑火”风险', rkS: '目标份额 ≥ 22%、共识 ≥ 13 · 拿不到共识一半分数的概率 · 基准 {0}',
    rkH1: '风险', rkH2: '历史分位', rkH3: '平均目标深度', rkH4: '备注',
    rkAway: '上次出场是第 {0} 周', rkPp: '出战 {0}',
    rkNote: '风险分数(逐周样本外)AUC {0}、Brier 技能 {1}%(区间 {2} 到 {3})。但特征是看过数据后挑的;独立复核把挑选也放进每一折里重做,只剩 AUC 0.553(0.505–0.609)、技能 +1.3%(区间包含 0):赛前信息大约只能解释 2% 的哑火风险。按它扣分没有降低误差;“深区型接球手打九折”是从 140 条规则里挑出来的,校正后 p ≈ 0.40,已否决。所以它只排序、不改数字。一场比赛里全队传球量崩到一半以下,在 {4} 个明星场次里只有 {5} 次。',
    rkLastT: '第 {0} 周的明星 · 结果', rkLastS: '{0} 人里 {1} 人哑火(基准 {2})', rkParts: '缺口:传球量 / 份额 / 效率', rkTg: '目标 {0}(共识 {1})', rkTeam: '全队 {0}(预期 {1})',
    csT: '案例档案 · 第 {0} 周', csS: '赛前每张榜单怎么说 · 实际发生了什么 · 为什么',
    cs_sneak: '{0}:只接 1 次球,却 2 次 tush-push 达阵', cs_smother: '{0}:为什么只接了几个球', cs_breakout: '{0}:没人关注的 10 个目标',
    csLine: '共识 {0} · 公布 {1} · 实际 <b>{2}</b>',
    csSneak: '赛前:他拿下球队近期推挤的 {0}(按近期加权约 {6} 次),冲球达阵期望 <b>{1}</b>(模型 {2},共识 {3});至少 1 次 {4},2 次以上 {5}。那一场他推挤 {7} 次,达阵 {8} 次。',
    csSneakV: '结论:角色看得出来,我们也比共识更早看见;但单场 2 次以上的概率赛前只有 {4},没有人能提前押中。他只拿到 {0} 个目标(共识 {1}),因为全队只传了 {2} 次(预期 {3})。',
    csSmother: '赛前:哑火风险 {0},在当周 {1} 名明星里从高到低排第 {6}(基准 {7});信心榜把他列在看低第 {2}(共 {3} 人)。目标共识 {4},实际 {5}。',
    csSmotherV: '结论:全队只出手 {0} 个目标(预期 {1}),这一场海鹰几乎不传球。他的缺口里,全队传球量 {2}、目标份额 {3}、效率 {4} 分。量的崩塌赛前看不出来:在明星场次里一年只有几次。',
    csBreak: '赛前:在“点名”名单上(当周 {0} 人之一);P(15+) {1},共识隐含 {2};在 {3} 人里按概率排第 {4}。信心榜看高第 {5}(职业生涯只有 {6} 场,信心被打折)。',
    csBreakV: '结论:规则圈中了他,但没人能把他单独挑出来:同一周还有 {0} 个人概率比他高。目标共识 {1},我们的模型 {2},实际 {3}。',
    csHist: '最近几周:目标 / 全队目标 / 上场', csNo: '–',
    rvT: '第 {0} 周最大的意外', rvS: '实际与共识差得最多的球员 · 我们赛前站在哪边',
    rvH1: '我们(模型)', rvH2: '意外', rvH3: '赛前榜单', rvRight: '模型方向对', rvWrong: '模型方向错', rvFlat: '模型与共识相同',
    rvCv: '信心榜{0}第 {1}', rvUpS: '看高', rvDnS: '看低', rvCall: '爆发点名', rvStar: '哑火风险 {0}', rvSneak: '推挤手 P(≥1) {0}', rvTeam: '全队目标 {0}(预期 {1})',
    rvNote: '这一周模型与共识方向不同的 {0} 名球员里,模型站对了 {1}。大多数意外两边都没看到:它们来自比赛里才发生的事(伤退、替补登场、全队几乎不传球)。',
    cardT: '独立判断', cardCv: '信心榜{0}第 {1}/{2}', cardCvP: '估计', cardBk: 'P(15+) {0}(共识隐含 {1})', cardRk: '哑火风险 {0}(明星 {1}/{2})', cardRo: '冲球达阵期望 {0} · P(≥1) {1}', rl_sneak: '推挤手', rl_qb: '推挤 QB', rl_gl: '门线跑卫', rl_bqb: '替补 QB 推挤手', wkSpan: '{0} 第 {1} 周 – {2} 第 {3} 周',
    cvChipTip: '信心 {0}(这一边第 {1}/{2})\n我们 {3} · 共识 {4}(PPR)', cvRow2: '我们 {0} · 共识 {1}',
    callsS2: '按“信心”排序:预计偏离 ÷ 该位置正常的误差幅度,只看可首发的球员。完整榜单、理由和历史战绩见“独立判断”页',
    nb_watch: '观察中', nb_known: '已知问题',
  });
  Object.assign(L.en, {
    calls: 'Our calls',
    cpT: 'Week {0} <mark>our calls</mark>',
    cpP: 'Outside experts publish nearly the same projections every week. This page holds only the places where we <b>differ</b> from them: four lists, each with its own out-of-sample record ({0}, {1} weeks; every week uses only what was known at the time). Where there is no evidence, it says so. None of these lists moves the published number: they answer “will this player land far from the consensus?”, not “what is his average?”. A name on several lists is not corroboration: the conviction list, the CALLs and the breakout shortlist mostly come from one signal (the model above the consensus), and that signal is already in the published number. This week’s lists use midweek injury tags and consensus while the record uses final pre-kickoff numbers, so the forward record counts a player who sits as a miss. All PPR.',
    cpNone: 'This refresh produced no calls (that pipeline step failed; the projections themselves are unaffected).',
    cpK1: 'conviction hit rate · matched baseline {0}', cpK2: 'CALL picks scoring 15+ · consensus implies {0} · published number {1}', cpK3: 'push-sneaker rush TDs / games · consensus expected {0}', cpK4: 'star receiver bust base rate',
    cpF1: 'Conviction: a real signal, not yet a unique one', cpF1p: 'Ten calls a side each week. {1} of {0} hit (interval {2}–{3}), against {4} for a matched baseline (same position, consensus band and season); on average {5} points in the called direction. But in {6}, the only season not used for tuning, the edge shrinks to {7} points (interval {8} to {9}, which includes 0), and the above side is level with its baseline; the same year, simply taking the largest gaps hit {10} against {11} for the conviction list. So it is an ordered list with reasons, and it does not move the number.',
    cpF2: 'Extreme duds are mostly dice', cpF2p: 'Star receivers score under half their consensus in {0} of games. Split up: {1} comes from efficiency per target, {2} from target share and only {3} from team passing volume. After an independent check, pre-game information explains only about 2% of dud risk (AUC 0.553), so the score ranks and does not shade.',
    cpF3: 'Where the experts do miss: push sneakers', cpF3p: 'Designated non-QB sneakers (who have sneaked this season) scored {1} rushing TDs in {0} games; the consensus expected {2} (p = {3}). Without the game that prompted the question it is still {4} against {5} (p = {6}, uncorrected; about 20 cuts were examined, so about {7} after correction). But only {8} of games have even one, two in a game is about 1%, and adding it to the average makes it worse (MAE {9} → {10}). So it is listed on its own and does not move the number.',
    cpF4: 'Breakouts: the range, not the man', cpF4p: 'About {0} players a week are projected at 8 or fewer; only {1} of them score 15+. The CALL rule hit {3} of {2} ({4}, interval {5}–{6}); the consensus implies {7}, the published number {8}. The rule was picked from many comparisons and is not significant after correction, so it is frozen from {9} and tracked separately. Which player, no ranking does better than the consensus.',
    clOurs: 'Ours', clCons: 'Cons.',
    cvT: 'Conviction list', cvS: 'conviction = expected miss of the consensus ÷ the usual error at the position · startable players only ({0}) · 10 a side',
    cvUp: 'above consensus', cvDn: 'below consensus', cvH1: 'Cons. → ours', cvH2: 'Conviction', cvH3: 'Why (ours vs consensus)', cvSide: '{0}: {1} · baseline {2}',
    cvNote: '“Ours” is the consensus plus the expected miss, not the published number; the published number is still the layer-8 blend. Reason numbers read “our projection vs the consensus projection”; bold is that item in points. Next to each heading: that side’s {0} hit rate and its matched baseline (startable players of the same position, consensus band and season, same side). The list’s rules are frozen from {1}.',
    cvRecT: 'Conviction record', cvRecS: '{0} calls · positive in the called direction in {2} of {1} weeks', cvRH: 'hit · base · n',
    cvRecNote: 'Pooled over three seasons, the calls beat their matched baseline by {0} points (interval {1} to {2}). But 2024–2025 were also used for tuning; in {3} alone the edge is {4} points (interval {5} to {6}, not significant): above {7} vs baseline {8}, below {9} vs {10}. The same year, taking the largest gaps hit {11} against {12} for the conviction list: the scoring formula itself adds nothing measurable. QB above calls in {3}: {13} (n {14}). “Base” is the hit rate of a random player on the same side (below is easier: scores are right-skewed). Forward record since the freeze: {15}.',
    cvFwd0: 'no results yet', cvFwd: '{1} of {0} hit', wkOne: '{0} wk {1}',
    cvLastT: 'Week {0} conviction list · results', cvLastS: '{0}/{1} hit · written before kickoff, not edited',
    why_tgt: 'targets {0} vs {1}', why_car: 'carries {0} vs {1}', why_rectd: 'rec TD {0} vs {1}', why_rushtd: 'rush TD {0} vs {1}', why_ypt: '{0} yds/target vs {1}', why_ypc: '{0} yds/carry vs {1}',
    why_passyd: '{0} pass yds vs {1}', why_passtd: 'pass TD {0} vs {1}', why_tsh: 'recent target share {0} (long {1})', why_snap: 'recent snaps {0} (long {1})', why_csh: 'recent carry share {0} (long {1})',
    why_vac: 'absences free {0} target share', why_squeeze: 'teammate back, share squeezed {0}', why_vacc: 'absences free {0} carry share', why_tilt: 'matchup {0}', why_gl: 'goal-line carries (long) {0}', why_ez: 'end-zone targets (long) {0}', why_q: 'questionable', why_new: 'under 8 career games',
    bkT: 'Breakout radar', bkS: 'among the {0} players projected at 8 or fewer, who is most likely to score 15+',
    bkH1: 'P(15+)', bkH2: 'Cons.-implied', bkH3: 'Lift', bkH4: 'Signals',
    bkCall: 'CALL', bkCallTip: 'Model at least {0} above the consensus, consensus between {1} and {2}.\nRecord: {4} of {3} scored 15+; the consensus implies {5}, the published number {6}. The rule is frozen and tracked forward.',
    bkCallH: 'CALL · our own call (rule frozen, tracked forward) · record {1} of {0} = {2}; the published number implies {3}', bkShortH: 'Shortlist · a ranking no better than the consensus (calibrated: about {0} score 15+)',
    bkLow: 'implied total < 18', bkMiss: 'missed team’s last game', bkPp: 'plays {0}', bkTsh: 'target share {0}', bkSnap: 'snaps {0} (4 gms {1})', bkVac: 'frees {0}',
    bkNote: '“Cons.-implied” is the 15+ probability from the consensus number (and position) alone; “lift” = ours ÷ cons.-implied. The shortlist is the top 15 by probability plus the top 5 by lift: it hits as often as sorting by the consensus or the published number, so it is not a call of our own. Orange tags are fade or risk signals.',
    bkRecT: 'Breakout record', bkRecS: 'base rate on {0} player-weeks · rules and ranking out of sample over {1} weeks',
    bkR1: 'Base rate: {1} of {0} player-weeks scored 15+ ({2}, about {3} a week). Players projected 0–2 almost never do ({4}); those at 7–8 about {5}.',
    bkR2: '<b>CALL rule</b> (model at least {0} above the consensus, consensus {1}–{2}): {4} of {3} hit = {5} (95% interval {6}–{7}). The consensus implies {8} ({9}); the published number {10} ({11}). One-sided week-bootstrap p: {12} against the consensus, {13} against the published number. But the rule was picked from about 100 comparisons; corrected, that is about 0.13–0.19 and 0.46: not yet proven. The rule is frozen from {14} and tracked separately: {15}. By season: {16}.',
    bkR3: 'Fade · team implied total under 18: {1} of {0}; the consensus implies {2} (p = {3}), but the published number implies {4} (p = {5}): it is already priced in.',
    bkR5: 'What does not work: the ranking itself. The weekly top 10 hits {0}; sorting by the consensus {1}, by the published number {2}; AUC {3} / {4} / {5}. Target share, air yards and red-zone looks are strong raw signals, but the experts already price them. Moving the published number toward the model is worse too (see the lab notebook).',
    bkFwd0: 'no results yet', bkFwd: '{1} of {0} (consensus expected {2})',
    bkLastT: 'Week {0} breakout radar · results', bkLastS: '{1} of {0} scored 15+ · CALLs {3} of {2}',
    roT: 'Specialist scoring roles', roS: 'push sneakers, sneaking starting QBs, goal-line backs · expected rushing TDs this week, if he plays',
    roSneak: 'Designated sneakers (non-QB · sneaked this season)', roBqb: 'Backup-QB sneakers · in no projection (he does not start, so the projections and the consensus give him 0)', roNoProj: 'backup', roQb: 'Starting QBs who sneak', roGl: 'Goal-line backs · team carry share from the 1 ≥ 30%',
    roH1: 'Rush TD · ours', roH2: 'Model', roH3: 'Cons.', roH4: 'Sneak share', roH5: 'Share at the 1', roH6: 'Plays',
    roRecT: 'Record of these roles', roRecS: '{0} · actual rushing TDs vs each side’s expectation',
    roR: '{0}: <b>{2}</b> in {1} games ({6} games with at least one) · ours {3} · model {4} · consensus {5}',
    roEx: 'Without the game that prompted the question (Barner, week 13): {1} in {0} games · ours {2} (p = {3}) · model {4} (p = {5}) · consensus {6} (p = {7}, uncorrected). The experts do under-price it; whether our model beats them is not yet established.',
    roRs: 'Sneakers', roRq: 'Sneaking QBs', roRg: 'Goal-line backs', roRb: 'Backup-QB sneakers',
    roBqbNote: 'The backup-QB sneaker sample is essentially one man: {0}. The rule (at least 2 sneaks as a backup this season, at least 40% of the team’s sneaks in those games) was written after seeing him, so it is a flag, not a validated pattern; games without a stat line count as 0.',
    roFact: 'From the 1: QB sneaks score {0} of the time (n {1}), non-QB sneaks {2} (n {3}), other runs {4} (n {5}). {6} sneaks identified since 2022 (QB {7}, non-QB {8}); against FTN hand charting the rule has precision {9} and recall {10}; non-QB sneaks alone {11} / {12}.',
    roPers: 'How sticky the role is: a non-QB who took k of his team’s last 5 sneaks takes the next one with probability {0}.',
    roNote: 'Why it does not move the number: adding the difference to the published number for these {0} games moved MAE {1} → {2} and bias {3} → {4}. The rest of these tight ends’ lines were already too high, and a 6-point touchdown does not happen in most weeks.',
    rkT: 'Star receiver dud risk', rkS: 'target share ≥ 22%, consensus ≥ 13 · chance of scoring under half the consensus · base {0}',
    rkH1: 'Risk', rkH2: 'Percentile', rkH3: 'aDOT', rkH4: 'Notes',
    rkAway: 'last played wk {0}', rkPp: 'plays {0}',
    rkNote: 'Risk score (week-by-week out of sample) AUC {0}, Brier skill {1}% (interval {2} to {3}). But its features were chosen after looking; an independent check that redoes the selection inside every fold leaves AUC 0.553 (0.505–0.609) and skill +1.3% (interval includes 0): pre-game information explains about 2% of dud risk. Shading by it did not reduce error; “deep threats × 0.9” was picked from 140 rules and has p ≈ 0.40 after correction, so it is rejected. It ranks and does not move the number. Team passing volume collapsing below half happened {5} times in {4} star games.',
    rkLastT: 'Week {0} stars · results', rkLastS: '{1} of {0} were duds (base {2})', rkParts: 'shortfall: volume / share / efficiency', rkTg: 'targets {0} (cons. {1})', rkTeam: 'team {0} (exp. {1})',
    csT: 'Case files · week {0}', csS: 'what each list said before kickoff · what happened · why',
    cs_sneak: '{0}: one catch, two tush-push touchdowns', cs_smother: '{0}: why so few catches', cs_breakout: '{0}: ten targets nobody saw coming',
    csLine: 'consensus {0} · published {1} · actual <b>{2}</b>',
    csSneak: 'Before kickoff: he had taken {0} of his team’s recent sneaks (about {6} on a recency-weighted count); expected rushing TDs <b>{1}</b> (model {2}, consensus {3}); at least one {4}, two or more {5}. In the game he ran {7} sneaks and scored on {8}.',
    csSneakV: 'Verdict: the role was visible, and we saw it before the consensus did; but the chance of two or more was only {4} before kickoff, which nobody can call in advance. He drew {0} targets (consensus {1}) because the team threw only {2} times (expected {3}).',
    csSmother: 'Before kickoff: dud risk {0}, ranked {6} of the {1} stars that week from riskiest down (base {7}); the conviction list had him {2} of {3} on the below side. Targets: consensus {4}, actual {5}.',
    csSmotherV: 'Verdict: the team threw only {0} targets (expected {1}); Seattle barely passed. Of his shortfall, team volume was {2}, target share {3} and efficiency {4} points. A volume collapse is not visible before kickoff: it happens a few times a year among stars.',
    csBreak: 'Before kickoff: on the CALL list (one of {0} that week); P(15+) {1}, consensus-implied {2}; ranked {4} of {3} by probability. Conviction list {5} on the above side (only {6} career games, so conviction was discounted).',
    csBreakV: 'Verdict: the rule caught him, but nobody could single him out: {0} players had a higher probability that week. Targets: consensus {1}, our model {2}, actual {3}.',
    csHist: 'Recent weeks: targets / team targets / snaps', csNo: '–',
    rvT: 'Week {0}’s biggest surprises', rvS: 'largest misses of the consensus · where we stood before kickoff',
    rvH1: 'Ours (model)', rvH2: 'Surprise', rvH3: 'Our lists said', rvRight: 'model on the right side', rvWrong: 'model on the wrong side', rvFlat: 'model = consensus',
    rvCv: 'conviction {0} #{1}', rvUpS: 'above', rvDnS: 'below', rvCall: 'breakout CALL', rvStar: 'dud risk {0}', rvSneak: 'sneaker P(≥1) {0}', rvTeam: 'team targets {0} (exp. {1})',
    rvNote: 'Of the {0} players where the model and the consensus disagreed on direction this week, the model was on the right side for {1}. Most surprises were seen by neither side: they come from things that happen during the game (injuries, a backup coming in, a team that barely passes).',
    cardT: 'Our calls', cardCv: 'conviction {0} {1}/{2}', cardCvP: 'estimate', cardBk: 'P(15+) {0} (cons.-implied {1})', cardRk: 'dud risk {0} (star {1}/{2})', cardRo: 'expected rush TD {0} · P(≥1) {1}', rl_sneak: 'push sneaker', rl_qb: 'sneaking QB', rl_gl: 'goal-line back', rl_bqb: 'backup-QB sneaker', wkSpan: '{0} wk {1} – {2} wk {3}',
    cvChipTip: 'conviction {0} ({1} of {2} on this side)\nours {3} · consensus {4} (PPR)', cvRow2: 'ours {0} · consensus {1}',
    callsS2: 'Ordered by conviction: expected miss of the consensus ÷ the usual error at the position, startable players only. Full lists, reasons and record on the Our calls page',
    nb_watch: 'on watch', nb_known: 'known issue',
  });
  const CA = H.calls || null;
  const pseudo = (r) => PBY.get(r.id) || { id: r.id, name: r.name, pos: r.pos, team: r.team, opp: r.opp, home: 1 };
  const trOf = (r) => (PBY.has(r.id) ? `<tr data-pid="${r.id}">` : '<tr class="static">');
  const whoR = (r) => { const p = PBY.get(r.id); return who(pseudo(r), p ? `${p.team} ${p.home ? 'vs' : '@'} ${p.opp}` : `${r.team} · ${r.opp}`); };
  const mark = (ok) => (ok == null ? '<span class="dim">–</span>' : `<span class="mk ${ok ? 'ok' : 'no'}">${ok ? '✓' : '✗'}</span>`);
  const wkOf = (tw) => tw % 100;
  const winStr = (w) => t('wkSpan', Math.floor(w[0] / 100), w[0] % 100, Math.floor(w[1] / 100), w[1] % 100);
  const wkStr = (tw) => t('wkOne', Math.floor(tw / 100), tw % 100);
  const stT = (st) => esc(t({ Questionable: 'q', Doubtful: 'd', Out: 'o' }[st] || '') || st);
  const ppt = (v) => (v == null || !isFinite(v) ? '–' : sg(v * 100, 1));
  const fpv = (p) => (p == null || !isFinite(p) ? '–' : p < 0.1 ? (+p).toPrecision(2) : (+p).toFixed(2));
  function rsn(w) {
    const k = w[0], v = w.slice(1);
    let s;
    if (['tgt', 'car', 'rectd', 'rushtd', 'ypt', 'ypc', 'passyd', 'passtd'].includes(k)) {
      const d = ['rectd', 'rushtd', 'passtd'].includes(k) ? 2 : k === 'passyd' ? 0 : 1;
      s = t('why_' + k, (+v[0]).toFixed(d), (+v[1]).toFixed(d)) + (v[2] != null ? ` <b>${sg(v[2])}</b>` : '');
    } else if (k === 'tsh' || k === 'snap' || k === 'csh') s = t('why_' + k, pct(v[0]), pct(v[1]));
    else if (k === 'vac' || k === 'vacc') s = t('why_' + k, pct(v[0])) + (v[1] && v[1].length ? ` · ${v[1].map(esc).join(', ')}` : '');
    else if (k === 'squeeze' || k === 'tilt') s = t('why_' + k, sgp(v[0]));
    else if (k === 'gl' || k === 'ez') s = t('why_' + k, f1(v[0]));
    else s = t('why_' + k);
    return `<span class="rs${k === 'q' || k === 'new' || k === 'squeeze' ? ' warn' : ''}">${s}</span>`;
  }
  function convBlock() {
    const C = CA.conv, live = C.live || [];
    const row = (r) => `${trOf(r)}<td class="rk">${r.rank}</td><td class="who">${whoR(r)}</td>
      <td class="n">${f1(r.cons)} <span class="dim">→</span> <b>${f1(r.ours)}</b></td>
      <td class="n"><b class="${r.side > 0 ? 'up' : 'dn'}">${sg(r.conv, 2)}</b></td>
      <td class="rsc">${(r.why || []).map(rsn).join('') || '<span class="dim">–</span>'}</td></tr>`;
    const tbl = (lab, cls, arr) => `<div class="callh ${cls}">${lab}</div><div class="tablebox"><table class="grid cvt"><thead><tr><th>#</th><th>${t('player')}</th><th class="n">${t('cvH1')}</th><th class="n">${t('cvH2')}</th><th>${t('cvH3')}</th></tr></thead>
      <tbody>${arr.map(row).join('') || '<tr class="static"><td colspan="5" class="dim">–</td></tr>'}</tbody></table></div>`;
    const CL = (C.record || {}).clean || {}, sd = (x) => (x && x.n ? ` <span class="dim sm">· ${t('cvSide', CL.season, pct(x.hit, 1), pct(x.null, 1))}</span>` : '');
    return `<section class="card"><h3>${t('cvT')}<small>${t('cvS', C.elig)}</small></h3>${tbl('▲ ' + t('cvUp') + sd(CL.above), 'up', live.filter((r) => r.side > 0))}${tbl('▼ ' + t('cvDn') + sd(CL.below), 'dn', live.filter((r) => r.side < 0))}
      <div class="pad note">${t('cvNote', CL.season, wkStr(C.record.frozen))}</div></section>`;
  }
  function convRec() {
    const R = CA.conv.record, A = R.all;
    const cell = (x) => (x && x.n ? `<td class="n"><b class="${x.hit > x.base + 0.02 ? 'up' : 'dim'}">${pct(x.hit, 1)}</b> <span class="dim">· ${pct(x.base, 1)} · ${x.n}</span></td>` : '<td class="n dim">–</td>');
    const bp = (k, v, side) => R['by_' + k].find((x) => x[k] === v && x.side === side);
    const ys = [...new Set(R.by_season.map((x) => x.season))], M = R.matched.all, CL = R.clean;
    const rows = [`<tr class="static"><td><b>${t('all')}</b></td>${cell({ ...R.above, base: R.base.above })}${cell({ ...R.below, base: R.base.below })}</tr>`]
      .concat(['QB', 'RB', 'WR', 'TE'].map((p) => `<tr class="static"><td>${posChip(p)}</td>${cell(bp('pos', p, 1))}${cell(bp('pos', p, -1))}</tr>`))
      .concat(ys.map((y) => `<tr class="static"><td>${y}</td>${cell(bp('season', y, 1))}${cell(bp('season', y, -1))}</tr>`)).join('');
    return `<section class="card"><h3>${t('cvRecT')}<small>${t('cvRecS', A.n, R.weeks, R.weeks_pos)}</small></h3>
      <div class="tablebox"><table class="grid"><thead><tr><th></th><th class="n">▲ ${t('cvRH')}</th><th class="n">▼ ${t('cvRH')}</th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="pad note">${t('cvRecNote', ppt(M.ex), ppt(M.lo), ppt(M.hi), CL.season, ppt(CL.all.ex), ppt(CL.all.lo), ppt(CL.all.hi), pct(CL.above.hit, 1), pct(CL.above.null, 1), pct(CL.below.hit, 1), pct(CL.below.null, 1),
        pct(CL.gap.hit, 1), pct(CL.all.hit, 1), CL.qb_above ? pct(CL.qb_above.hit, 1) : '–', CL.qb_above ? CL.qb_above.n : 0, R.fwd ? t('cvFwd', R.fwd.n, pct(R.fwd.hit, 1)) : t('cvFwd0'))}</div></section>`;
  }
  function convLast() {
    const C = CA.conv, rows = (C.last || []).filter((r) => r.act != null);
    if (!rows.length) return '';
    const ok = (r) => (r.act - r.cons) * r.side > 0;
    const row = (r) => `${trOf(r)}<td class="rk"><b class="${r.side > 0 ? 'up' : 'dn'}">${r.side > 0 ? '▲' : '▼'}</b>${r.rank}</td><td class="who">${whoR(r)}</td><td class="n">${f1(r.cons)}</td><td class="n">${f1(r.ours)}</td><td class="n"><b>${f1(r.act)}</b></td><td class="n">${mark(ok(r))}</td></tr>`;
    return `<section class="card"><h3>${t('cvLastT', wkOf(C.last_week))}<small>${t('cvLastS', rows.filter(ok).length, rows.length)}</small></h3><div class="tablebox"><table class="grid"><thead><tr><th></th><th>${t('player')}</th><th class="n">${t('clCons')}</th><th class="n">${t('clOurs')}</th><th class="n">${t('actual')}</th><th class="n"></th></tr></thead><tbody>${rows.map(row).join('')}</tbody></table></div></section>`;
  }
  const bkTip = (K) => esc(t('bkCallTip', K.rule.gap, K.rule.lo, K.rule.hi, K.call.n, K.call.hits, f1(K.call.exp), f1(K.call.exp_pub)));
  function brkBlock() {
    const K = CA.brk, live = K.live || [];
    const sig = (r) => [r.call ? `<span class="tag live" data-tip="${bkTip(K)}">${t('bkCall')}</span>` : '', r.status ? `<span class="rs warn">${stT(r.status)}</span>` : '',
      r.pplay != null && r.pplay < 0.9 ? `<span class="rs warn">${t('bkPp', pct(r.pplay))}</span>` : '', r.miss ? `<span class="rs warn">${t('bkMiss')}</span>` : '', r.low ? `<span class="rs warn">${t('bkLow')}</span>` : '',
      r.tsh != null ? `<span class="rs">${t('bkTsh', pct(r.tsh, 1))}</span>` : '', r.snp1 != null ? `<span class="rs">${t('bkSnap', pct(r.snp1), pct(r.snp4))}</span>` : '', r.vac >= 0.15 ? `<span class="rs">${t('bkVac', pct(r.vac))}</span>` : ''].join('');
    const row = (r) => `${trOf(r)}<td class="rk">${r.rank}</td><td class="who">${whoR(r)}</td><td class="n">${f1(r.cons)}</td><td class="n"><b>${pct(r.p15c, 1)}</b></td><td class="n dim">${pct(r.pc, 1)}</td>
      <td class="n ${r.lift >= 1.2 ? 'up' : r.lift <= 0.85 ? 'dn' : 'dim'}">×${f2(r.lift)}</td><td class="rsc">${sig(r)}</td></tr>`;
    const tbl = (lab, cls, arr) => `<div class="callh ${cls}">${lab}</div><div class="tablebox"><table class="grid cvt"><thead><tr><th>#</th><th>${t('player')}</th><th class="n">${t('clCons')}</th><th class="n">${t('bkH1')}</th><th class="n">${t('bkH2')}</th><th class="n">${t('bkH3')}</th><th>${t('bkH4')}</th></tr></thead>
      <tbody>${arr.map(row).join('') || '<tr class="static"><td colspan="7" class="dim">–</td></tr>'}</tbody></table></div>`;
    const calls = live.filter((r) => r.call), short = live.filter((r) => !r.call).sort((a, b) => a.rank - b.rank);
    return `<section class="card"><h3>${t('bkT')}<small>${t('bkS', K.elig)}</small></h3>${tbl(t('bkCallH', K.call.n, K.call.hits, pct(K.call.rate, 1), pct(K.call.implied_pub, 1)), 'up', calls)}${tbl(t('bkShortH', short.length ? pct(short[0].p15c) : '–'), '', short)}
      <div class="pad note">${t('bkNote')}</div></section>`;
  }
  function brkRec() {
    const K = CA.brk, b = K.base, bd = K.bands || [], c = K.call, o = K.oos, fi = K.fade_implied;
    const lo = bd.length ? bd[1] : null, hi = bd.length ? bd[bd.length - 1] : null;
    return `<section class="card"><h3>${t('bkRecT')}<small>${t('bkRecS', b.n.toLocaleString(), o.weeks)}</small></h3><div class="pad prose" style="font-size:13.5px">
      <p>${t('bkR1', b.n.toLocaleString(), b.hits, pct(b.rate, 1), f1(b.per_week), lo ? pct(lo.rate, 1) : '–', hi ? pct(hi.rate, 1) : '–')}</p>
      <p>${t('bkR2', K.rule.gap, K.rule.lo, K.rule.hi, c.n, c.hits, pct(c.rate, 1), pct(c.lo, 1), pct(c.hi, 1), f1(c.exp), pct(c.implied, 1), f1(c.exp_pub), pct(c.implied_pub, 1), fpv(c.p), fpv(c.p_pub), wkStr(K.frozen),
        K.call_fwd ? t('bkFwd', K.call_fwd.n, K.call_fwd.hits, f1(K.call_fwd.exp)) : t('bkFwd0'), Object.entries(c.by_season || {}).map(([y, x]) => `${y} ${x.hits}/${x.n} (${f1(x.exp)})`).join(' · '))}</p>
      ${fi ? `<p>${t('bkR3', fi.n, fi.hits, f1(fi.exp), fpv(fi.p), f1(fi.exp_pub), fpv(fi.p_pub))}</p>` : ''}
      <p>${t('bkR5', pct(o.top10.ours.prec, 1), pct(o.top10.cons.prec, 1), pct(o.top10.pub.prec, 1), o.auc.ours.toFixed(3), o.auc.cons.toFixed(3), o.auc.pub.toFixed(3))}</p></div></section>`;
  }
  function brkLast() {
    const K = CA.brk, rows = (K.last || []).filter((r) => r.act != null);
    if (!rows.length) return '';
    const hit = (r) => r.act >= K.rule.pts, calls = rows.filter((r) => r.call);
    const row = (r) => `${trOf(r)}<td class="rk">${r.rank}</td><td class="who">${whoR(r)}</td><td class="n">${f1(r.cons)}</td><td class="n">${pct(r.p15c, 1)}${r.call ? ` <span class="tag live" data-tip="${bkTip(K)}">${t('bkCall')}</span>` : ''}</td><td class="n"><b>${f1(r.act)}</b></td><td class="n">${hit(r) ? mark(true) : '<span class="dim">·</span>'}</td></tr>`;
    return `<section class="card"><h3>${t('bkLastT', wkOf(K.last_week))}<small>${t('bkLastS', rows.length, rows.filter(hit).length, calls.length, calls.filter(hit).length)}</small></h3><div class="tablebox"><table class="grid"><thead><tr><th>#</th><th>${t('player')}</th><th class="n">${t('clCons')}</th><th class="n">${t('bkH1')}</th><th class="n">${t('actual')}</th><th class="n">15+</th></tr></thead><tbody>${rows.map(row).join('')}</tbody></table></div></section>`;
  }
  function roleBlock() {
    const RO = CA.roles, lv = RO.live || [];
    const row = (r, k) => `${trOf(r)}<td class="who">${whoR(r)}</td><td class="n"><b>${f2(r.ours)}</b></td><td class="n dim">${f2(r.model)}</td><td class="n dim">${f2(r.cons)}</td><td class="n">${pct(r.p1, 1)}</td><td class="n">${pct(r.p2, 1)}</td><td class="n">${pct(r[k])}</td><td class="n${r.pp != null && r.pp < 0.9 ? ' dn' : ' dim'}">${r.role === 'bqb' ? t('roNoProj') : pct(r.pp)}</td></tr>`;
    const tbl = (lab, arr, k, kl) => (arr.length ? `<div class="callh">${lab}</div><div class="tablebox"><table class="grid"><thead><tr><th>${t('player')}</th><th class="n">${t('roH1')}</th><th class="n">${t('roH2')}</th><th class="n">${t('roH3')}</th><th class="n">P(≥1)</th><th class="n">P(≥2)</th><th class="n">${t(kl)}</th><th class="n">${t('roH6')}</th></tr></thead><tbody>${arr.map((r) => row(r, k)).join('')}</tbody></table></div>` : '');
    return `<section class="card"><h3>${t('roT')}<small>${t('roS')}</small></h3>
      ${tbl(t('roSneak'), lv.filter((r) => r.role === 'sneak'), 'sn_sh', 'roH4')}${tbl(t('roBqb'), lv.filter((r) => r.role === 'bqb'), 'sn_sh', 'roH4')}${tbl(t('roQb'), lv.filter((r) => r.role === 'qb'), 'sn_sh', 'roH4')}${tbl(t('roGl'), lv.filter((r) => r.role === 'gl' && r.pos === 'RB').sort((a, b) => b.ours - a.ours).slice(0, 12), 'sh1', 'roH5')}</section>`;
  }
  function roleRec() {
    const RO = CA.roles, R = RO.record, c = RO.census, f = c.from1, pn = c.persist.nonqb;
    const win = winStr(RO.window || [0, 0]);
    const line = (lab, x) => `<p>${t('roR', lab, x.n, x.td, f1(x.exp.ours), f1(x.exp.model), f1(x.exp.cons), x.td_games ?? '–')}</p>`;
    const lf = R.sneak.lift || {}, ex = R.sneak.ex, nq = c.rule_nq || {};
    return `<section class="card"><h3>${t('roRecT')}<small>${t('roRecS', win)}</small></h3><div class="pad prose" style="font-size:13.5px">
      ${line(t('roRs'), R.sneak)}${ex && ex.n ? `<p class="dim">${t('roEx', ex.n, ex.td, f1(ex.exp.ours), fpv(ex.p.ours), f1(ex.exp.model), fpv(ex.p.model), f1(ex.exp.cons), fpv(ex.p.cons))}</p>` : ''}${R.bqb && R.bqb.n ? line(t('roRb'), R.bqb) + `<p class="dim">${t('roBqbNote', esc([...new Set((R.bqb.names || []).filter((x) => x.td > 0).map((x) => `${x.name} ${x.season} (${x.sneaks} / ${x.td} TD)`))].join(', ') || '–'))}</p>` : ''}${line(t('roRq'), R.qb)}${line(t('roRg'), R.gl_rb)}
      <p>${t('roFact', pct(f.qb_sneak.td, 1), f.qb_sneak.n, pct(f.other_sneak.td, 1), f.other_sneak.n, pct(f.run.td, 1), f.run.n, c.n.toLocaleString(), c.qb.toLocaleString(), c.other, c.rule.precision.toFixed(3), c.rule.recall.toFixed(3), f2(nq.precision), f2(nq.recall))}</p>
      <p>${t('roPers', pn.map((x) => `k=${x.k} → ${pct(x.p)}`).join(' · '))}</p>
      ${lf.n ? `<p class="dim">${t('roNote', lf.n, lf.mae_before.toFixed(3), lf.mae_after.toFixed(3), sg(lf.bias_before, 2), sg(lf.bias_after, 2))}</p>` : ''}</div></section>`;
  }
  function starBlock() {
    const ST = CA.star, live = ST.live || [];
    const row = (r) => `${trOf(r)}<td class="who">${whoR(r)}</td><td class="n">${f1(r.cons)}</td><td class="n"><b class="${r.p >= ST.base.bust * 1.25 ? 'dn' : r.p <= ST.base.bust * 0.75 ? 'up' : ''}">${pct(r.p, 1)}</b></td><td class="n dim">${pct(r.pct)}</td><td class="n">${f1(r.adot)}</td>
      <td class="rsc">${r.status ? `<span class="rs warn">${stT(r.status)}</span>` : ''}${r.pplay != null && r.pplay < 0.95 ? `<span class="rs warn">${t('rkPp', pct(r.pplay))}</span>` : ''}${r.away && r.lastw ? `<span class="rs warn">${t('rkAway', r.lastw)}</span>` : ''}</td></tr>`;
    return `<section class="card"><h3>${t('rkT')}<small>${t('rkS', pct(ST.base.bust, 1))}</small></h3><div class="tablebox"><table class="grid"><thead><tr><th>${t('player')}</th><th class="n">${t('clCons')}</th><th class="n">${t('rkH1')}</th><th class="n">${t('rkH2')}</th><th class="n">${t('rkH3')}</th><th>${t('rkH4')}</th></tr></thead><tbody>${live.map(row).join('')}</tbody></table></div>
      <div class="pad note">${t('rkNote', ST.score.auc.toFixed(3), f1(ST.score.skill), f1(ST.score.skill_ci[0]), f1(ST.score.skill_ci[1]), ST.base.n, ST.base.vol_half.n)}</div></section>`;
  }
  function starLast() {
    const ST = CA.star, rows = (ST.last || []).filter((r) => r.act != null);
    if (!rows.length) return '';
    const parts = (r) => (r.parts ? `<span class="dim" data-tip="${esc(t('rkParts'))}">${r.parts.slice(0, 3).map((x) => sg(x)).join(' / ')}</span>` : '');
    const row = (r) => `${trOf(r)}<td class="who">${whoR(r)}</td><td class="n">${pct(r.p, 1)}</td><td class="n">${f1(r.cons)}</td><td class="n"><b>${f1(r.act)}</b></td><td class="n">${r.bust ? mark(false) : '<span class="dim">·</span>'}</td>
      <td class="rsc">${r.tg ? `<span class="rs">${t('rkTg', f0(r.tg[0]), f1(r.tg[1]))}</span>` : ''}${r.T ? `<span class="rs${r.T[0] <= 0.6 * r.T[1] ? ' warn' : ''}">${t('rkTeam', f0(r.T[0]), f1(r.T[1]))}</span>` : ''}${parts(r)}</td></tr>`;
    return `<section class="card"><h3>${t('rkLastT', wkOf(ST.last_week))}<small>${t('rkLastS', rows.length, rows.filter((r) => r.bust).length, pct(ST.base.bust, 1))}</small></h3><div class="tablebox"><table class="grid"><thead><tr><th>${t('player')}</th><th class="n">${t('rkH1')}</th><th class="n">${t('clCons')}</th><th class="n">${t('actual')}</th><th class="n"></th><th>${t('rkParts')}</th></tr></thead><tbody>${rows.map(row).join('')}</tbody></table></div></section>`;
  }
  function casesBlock() {
    const cs = CA.cases || [];
    if (!cs.length) return '';
    const one = (c) => {
      const lines = [];
      if (c.kind === 'sneak' && c.role) {
        lines.push(t('csSneak', pct(c.role.share), f2(c.role.x), f2(c.td.model), f2(c.td.cons), pct(c.role.p1, 1), pct(c.role.p2, 1), f1(c.role.ev), c.role.n, c.role.td));
        lines.push(`<b>${t('csSneakV', f0(c.tgt.act), f1(c.tgt.cons), f0(c.team_tgt.act), f1(c.team_tgt.exp), pct(c.role.p2, 1))}</b>`);
      } else if (c.kind === 'smother' && c.star) {
        lines.push(t('csSmother', pct(c.star.p, 1), c.star.n, c.conv.rank ?? '–', c.conv.n, f1(c.tgt.cons), f0(c.tgt.act), c.star.rank, pct(c.star.base, 1)));
        lines.push(`<b>${t('csSmotherV', f0(c.team_tgt.act), f1(c.team_tgt.exp), sg(c.star.parts[0]), sg(c.star.parts[1]), sg(c.star.parts[2]))}</b>`);
      } else if (c.kind === 'breakout' && c.brk) {
        lines.push(t('csBreak', c.brk.calls, pct(c.brk.p15, 1), pct(c.brk.pc, 1), c.brk.n, c.brk.rank, c.conv.rank ?? '–', c.conv.games ?? '–'));
        lines.push(`<b>${t('csBreakV', c.brk.rank - 1, f1(c.tgt.cons), f1(c.tgt.model), f0(c.tgt.act))}</b>`);
      }
      const hist = (c.hist || []).map((h) => `<td class="n">${h[0]}</td>`).join(''), hv = (i, fm) => (c.hist || []).map((h) => `<td class="n">${fm(h[i])}</td>`).join('');
      return `<div class="case"><div class="whoin">${avatar(pseudo(c), 52)}<div><h4>${t('cs_' + c.kind, esc(c.name))}</h4><div class="sub">${posChip(c.pos)}<span>${c.team} · ${c.opp}</span></div></div></div>
        <div class="csl">${t('csLine', f1(c.cons), f1(c.pub), f1(c.act))}</div>${lines.map((x) => `<p>${x}</p>`).join('')}
        ${hist ? `<div class="note">${t('csHist')}</div><div class="tablebox"><table class="mini"><tr><th>${t('wk')}</th>${hist}</tr><tr><td>${t('tgt')}</td>${hv(1, f0)}</tr><tr><td>${S.lang === 'zh' ? '全队' : 'Team'}</td>${hv(2, f0)}</tr><tr><td>${t('snap')}</td>${hv(3, (x) => pct(x))}</tr></table></div>` : ''}</div>`;
    };
    return `<section class="card"><h3>${t('csT', cs[0].week)}<small>${t('csS')}</small></h3><div class="cases">${cs.map(one).join('')}</div></section>`;
  }
  function reviewBlock() {
    const V = CA.review;
    if (!V || !V.rows || !V.rows.length) return '';
    const said = (r) => {
      const o = [];
      if (r.crk) o.push(t('rvCv', r.crk > 0 ? t('rvUpS') : t('rvDnS'), Math.abs(r.crk)));
      if (r.call) o.push(t('rvCall'));
      if (r.star && r.pb != null) o.push(t('rvStar', pct(r.pb, 1)));
      if (r.sneak) o.push(t('rvSneak', pct(r.sneak.p1, 1)));
      if (r.T && r.T[0] != null && r.T[1] && r.T[0] <= 0.6 * r.T[1]) o.push(t('rvTeam', f0(r.T[0]), f1(r.T[1])));
      return o.map((x) => `<span class="rs">${x}</span>`).join('');
    };
    const side = (r) => (r.side === 0 ? `<span class="dim" data-tip="${esc(t('rvFlat'))}">=</span>` : mark(r.side * r.surp > 0));
    const row = (r) => `${trOf(r)}<td class="who">${whoR(r)}</td><td class="n">${f1(r.cons)}</td><td class="n">${f1(r.raw)} ${side(r)}</td><td class="n"><b>${f1(r.act)}</b></td><td class="n ${r.surp > 0 ? 'up' : 'dn'}"><b>${sg(r.surp)}</b></td><td class="rsc">${said(r)}</td></tr>`;
    return `<section class="card"><h3>${t('rvT', V.week)}<small>${t('rvS')}</small></h3><div class="tablebox"><table class="grid cvt"><thead><tr><th>${t('player')}</th><th class="n">${t('clCons')}</th><th class="n">${t('rvH1')}</th><th class="n">${t('actual')}</th><th class="n">${t('rvH2')}</th><th>${t('rvH3')}</th></tr></thead><tbody>${V.rows.map(row).join('')}</tbody></table></div>
      <div class="pad note">${t('rvNote', V.side.n, pct(V.side.right, 1))}</div></section>`;
  }
  function callsCard(p) {
    const c = p.calls;
    if (!c) return '';
    const o = [];
    if (c.cv) o.push(`<span class="rs ${c.cv.side > 0 ? 'upc' : 'dnc'}">${t('cardCv', c.cv.side > 0 ? '▲' : '▼', c.cv.r, c.cv.n)} · ${t('cardCvP')} ${f1(c.cv.p)}</span>`);
    if (c.bk && (c.bk.r <= 20 || c.bk.call)) o.push(`<span class="rs">${t('cardBk', pct(c.bk.p, 1), pct(c.bk.c, 1))}</span>${c.bk.call ? `<span class="tag live">${t('bkCall')}</span>` : ''}`);
    if (c.rk) o.push(`<span class="rs">${t('cardRk', pct(c.rk.p, 1), c.rk.r, c.rk.n)}</span>`);
    if (c.ro) o.push(`<span class="rs">${t('rl_' + c.ro.t)} · ${t('cardRo', f2(c.ro.x), pct(c.ro.p1, 1))}</span>`);
    if (c.bd) {
      const R = (H.bold || {}).rule, cut = (R && (c.bd.s === 'boom' ? R.boom_top : R.bust_out)[p.pos]) || '–';
      o.push(`<a class="rs ${c.bd.s === 'boom' ? 'upc' : 'dnc'}" href="#bold">${t('cardBd_' + c.bd.s, pct(c.bd.p, 1), pct(c.bd.c, 1), p.pos, cut)} →</a>`);
    }
    return o.length ? `<section class="card"><h3>${t('cardT')}<small><a href="#calls">${t('calls')} →</a></small></h3><div class="pad rsc">${o.join('')}</div></section>` : '';
  }
  function renderCalls() {
    const m = H.meta;
    if (!CA || !CA.conv || !CA.brk || !CA.star || !CA.roles) { app.innerHTML = pageHero(t('cpT', m.week), t('cpNone')); return; }
    const C = CA.conv.record, K = CA.brk, RS = CA.roles.record.sneak, ST = CA.star, w = C.window;
    const win = winStr(w);
    const M = C.matched.all, CL = C.clean, ex = RS.ex || { exp: {}, p: {} };
    const stats = `<div class="pstats"><span><b>${pct(C.all.hit, 1)}</b>${t('cpK1', pct(M.null, 1))}</span><span><b>${K.call.hits}/${K.call.n}</b>${t('cpK2', f1(K.call.exp), f1(K.call.exp_pub))}</span><span><b>${RS.td}/${RS.n}</b>${t('cpK3', f2(RS.exp.cons))}</span><span><b>${pct(ST.base.bust, 1)}</b>${t('cpK4')}</span></div>`;
    const fn = (h, p) => `<div class="fnd"><h4>${h}</h4><p>${p}</p></div>`;
    const lf = RS.lift || {};
    const finds = `<section class="card"><div class="fnds f4">
      ${fn(t('cpF1'), t('cpF1p', C.all.n, pct(C.all.hit, 1), pct(C.all.lo, 1), pct(C.all.hi, 1), pct(M.null, 1), sg(C.all.signed, 2), CL.season, ppt(CL.all.ex), ppt(CL.all.lo), ppt(CL.all.hi), pct(CL.gap.hit, 1), pct(CL.all.hit, 1)))}
      ${fn(t('cpF2'), t('cpF2p', pct(ST.base.bust, 1), pct(ST.parts.eff), pct(ST.parts.share), pct(ST.parts.vol)))}
      ${fn(t('cpF3'), t('cpF3p', RS.n, RS.td, f2(RS.exp.cons), fpv(RS.p.cons), ex.td ?? '–', f2(ex.exp.cons), fpv(ex.p.cons), ex.p.cons != null ? fpv(Math.min(1, 20 * ex.p.cons)) : '–', pct(RS.any), f2(lf.mae_before), f2(lf.mae_after)))}
      ${fn(t('cpF4'), t('cpF4p', Math.round(K.base.elig_pw), pct(K.base.rate, 1), K.call.n, K.call.hits, pct(K.call.rate, 1), pct(K.call.lo, 1), pct(K.call.hi, 1), f1(K.call.exp), f1(K.call.exp_pub), wkStr(K.frozen)))}</div></section>`;
    app.innerHTML = `${pageHero(t('cpT', m.week), t('cpP', win, C.weeks) + stats)}
      <div class="stack">${finds}${convBlock()}<div class="g2">${convRec()}${convLast()}</div>
        ${brkBlock()}<div class="g2">${brkRec()}${brkLast()}</div>
        ${casesBlock()}${reviewBlock()}
        ${roleBlock()}${roleRec()}
        <div class="g2">${starBlock()}${starLast()}</div></div>`;
  }

  /* ------------------------------------------------------------------ bold takes */
  Object.assign(L.zh, {
    bold: '大胆预测',
    bdT: '第 {0} 周 <mark>大胆预测</mark>',
    bdP: '不是 ±1 分的微调,是直接下结论:谁会冲进本位置前排,谁会跌出可首发线。<b>爆发</b>读我们收缩前的结构模型:公布的预测会把模型往共识拉:本周只取模型和共识之差的 0.55 倍,差先截在 ±3 分以内,所以模型部分最多只能把数字推离共识约 1.65 分(这两个系数每周按更早的数据重估,因子层和战术层另加),上一版的爆发卡因此几乎都是“+1.5 到 +1.65 分”;这里不拉。<b>哑火</b>读我们公布的数字。每张卡写明要发生什么、我们给的概率和共识给的概率。大胆的代价是多数单个判断会落空;要赢的是说中的次数比共识预计的多:回测做到了,但 2024–25 也被用来调模型参数,对模型来说是样本内;唯一干净的历史窗口 2026 年,爆发一边没有做到。所以最终以赛前写入的前瞻记录为准。这些判断不改动公布的预测。{0} {1}',
    bdCons: '名单所用的共识数据下载于 {0}。', bdConsNow: '名单所用的共识数据下载于 {0};本次构建的共识下载于 {1},只用于“按最新数据”的提示。',
    bdLog_git: '这份名单于 {0} 写入记录,{1} 提交到代码库,入选的人之后不再改动。', bdLog_git0: '这份名单于 {0} 写入记录,已提交到代码库(这份副本看不到最早的提交时间),入选的人之后不再改动。', bdLogGap: '用来对照的简单规则名单是后来补进去的,只补了这一次,时间 {0}{1}。', bdLogGapB: ',在本周第一场比赛开球前',
    bdLog_file: '这份名单于 {0} 写入记录文件,但还没有提交到代码库:每日自动更新从干净副本重建时会重新写入,时间和人选都可能变,所以还不算冻结。',
    bdLog_new: '这份名单由本次构建于 {0} 写入记录文件,还没有提交到代码库:下一次每日自动更新会重新写入,时间和人选都可能变,所以还不算冻结。',
    bdLog_unreadable: '记录文件无法读取,本次没有写入,也没有覆盖它;这份名单不算记录。', bdLog_off: '这是对指定周的重建,不写入记录;这份名单不算记录。',
    bdLog_thin: '本次共识数据不完整({0}),不写入记录;这份名单不算记录。', bdLog_late: '比赛已经开始,来不及在开球前写入记录;这份名单不算记录。',
    bdK0: '前瞻记录(命中 / 判断)· 从{0}开始 · 唯一干净的检验{1}', bdPend: ' · {0} 次待计分', bdPendNo: ' · 本周名单还没有提交,不计入',
    bdK1: '爆发回测命中 · 共识预计 {0} · 模型预计 {1} · 事后选定', bdK2: '哑火回测命中 · 共识预计 {0} · 事后选定', bdK3: '其中 2026 年爆发 · 共识预计 {0} · 模型预计 {1}',
    bdBoomH: '爆发:冲进前排', bdBustH: '哑火:跌出首发线',
    bdEvB: '命中 = 本周进 WR / RB 前 12 或 TE 前 6(PPR);没出场算落空 · 只挑共识排在可首发线以外的人',
    bdEvU: '命中 = 本周跌到 WR / RB 第 36 名以后或 TE 第 18 名以后;没出场也算 · 只挑共识可首发的人',
    bdPo: '我们给', bdPc: '共识给',
    bdPub: ' · 公布 {0} 分',
    bdNext: '下一位:{0}', bdNoRec: '比赛已开始,未写入记录', bdLateSide: '这一边的人所在的比赛在名单写入记录前都已开始,所以本周这一边没有记录、不计分;上面是规则此刻的名单,仅供参考。', bdTie: '第三个名额与 {0} 并列({1}),按规则依次比{2}决出。',
    bdDiffers: '按最新数据,规则现在会选 {0};记录不改。', bdSkipped: '比赛已开始、未写入记录:{0}。',
    bdGone: '按最新数据已不在名单(记录不改)', bdSame: '同场:{0}', bdStreak: '按规则重算:连续第 {0} 周入选', bdSeas: '按规则重算,本季此前入选 {0} 次 · 中 {1} · 共识预计 {2}',
    bdF_cv_up: '也在信心榜(看高)', bdF_cv_dn: '也在信心榜(看低)', bdF_call: '也是爆发“点名”', bdF_rk3: '也在哑火风险前 3', bdF_ro: '特殊冲球角色',
    bdSideB: '回测(事后选定):{0} 次中 {1},共识预计 {2},模型自己预计 {3}。2026 年:{4} 次中 {5},共识预计 {6},模型预计 {7}。',
    bdSideU: '回测(事后选定):{0} 次中 {1},共识预计 {2},我们预计 {3}。2026 年:{4} 次中 {5},共识预计 {6}。WR:{7}。', bdWr: '{0} 次中 {1},共识预计 {2}',
    bw_tg: '目标:我们 {0},共识 {1}', bw_car: '冲球:我们 {0},共识 {1}', bw_td: '达阵:我们 {0},共识 {1}', bw_eff: '每次触球码数:我们 {0},共识 {1}',
    bw_model: '模型 {0} 分,共识 {1}', bw_num: '我们 {0} 分,共识 {1}', bw_fl: '因子层 · {0} {1} 分', bw_tac: '战术层 {0} 分',
    bw_gl: '预计每场门线冲球 {0} 次', bw_vac: '队友缺阵,{1}份额预计 {0}', bw_ret: '队友回归,{1}份额预计 −{0}', bw_snap: '近期上场 {0}(长期 {1})', bw_snapdn: '近期上场 {0}(长期 {1})',
    bw_imp: '球队预期得分 {0}', bw_implo: '球队预期得分只有 {0}', bw_qbout: '上一场的首发 QB {0}:{1}', bw_q: '本周出战成疑', bw_tgS: '目标', bw_carS: '冲球',
    bdRecT: '回测战绩', bdRecS: '事后选定 · 每周的概率只用更早几周的数据拟合 · 区间为按周重抽样 95% · 已知的前视偏差见“方法与限制”',
    bdPost: '这是第四版,也是看过这些结果之后定下的。第三版的爆发判断读收缩后的公布数字,模型部分最多只能离共识约 1.65 分,只能挑出深度冷门、写成“+1.5 到 +1.65 分”,太胆小,已退役(它在第 14 周写下的名单照样计分,见前瞻记录);第四版改读收缩前的模型,按“模型概率比共识高多少”排序,排序方式、12% 的门槛等是在约 30 个爆发变体里看过结果后选的(哑火一边也重测了约 30 个变体,最后沿用第三版)。所以回测会高估今后的表现;前后 210 多次比较,没有做多重检验校正。哑火规则沿用第三版。',
    bdH0: '窗口', bdH1: '判断', bdH2: '命中', bdH3: '共识预计', bdH4: '我们预计', bdH5: '多出', bdH5r: '(95% 区间)', bdH6: 'p', bdH7: '简单规则多出',
    bdW_dev: '2024–2025', bdW_pre: '2026 第 1–{0} 周', bdW_all: '合计',
    bdRec1: '“简单规则”= 同一批人里每周挑同样多个分歧最大的人(爆发看模型分歧,哑火看公布数字分歧),平局平分名额;比的是各自比共识多出的命中:爆发比它多 {8}(p {9}),哑火多 {10}(p {11})。“我们预计”= 按卡上的概率应该命中的次数:爆发 {0} 对实际 {1}(2024–25 {4} 对 {5};2026 {6} 对 {7}),哑火 {2} 对 {3}。',
    bdClean: '去掉没出场的判断(没出场按 0 分:爆发算落空,哑火算命中):爆发 {0} 次中 {1},共识预计 {2}(去掉 {3} 次);哑火 {4} 次中 {5},共识预计 {6}(去掉 {7} 次)。',
    bdRec2: '爆发:去掉最好的 3 周仍多出 {0};{1} 次判断同时出现在信心榜或“点名”上(中 {2},预计 {3}),其余 {4} 次中 {5}(预计 {6})。去掉球队换了 QB 的判断:{7} 次中 {8},预计 {9}(p {10})。',
    bdRec3: '哑火:去掉最好的 3 周仍多出 {0};{1} 次同时在信心榜或哑火风险前 3(中 {2},预计 {3}),其余 {4} 次中 {5}(预计 {6})。去掉球队换了 QB 的判断:{7} 次中 {8},预计 {9}(p {10})。',
    bdRec4: '在全部候选人里(爆发 {0} 人次、哑火 {1} 人次),我们的概率排序能力和共识差不多(AUC {2} 对 {3};{4} 对 {5}):优势如果有,也只在挑出来的这几个人身上,不是整体比共识准。',
    bdRec4x: '例外:{0}{1}一边的全池对数似然比共识高 {2}(区间 {3} 到 {4})。',
    bdFwT: '前瞻记录', bdFwS: '从{0}开始 · 赛前写入,赛后按数据统计计分',
    bdFw0: '计分对比三样:共识预计的命中数、卡上概率预计的命中数、简单规则(同一批人里分歧最大的同样多个人)的命中数。只有开球前写入记录的周才算数;没有记录的周按规则事后重算,单独列出,不算干净检验。至少 30 个记录周、多出的命中 p < 0.05、且不比简单规则差,才算被证明;30 周后仍为负,这一边就撤掉。记录文件:pipeline/bold_log_v4.json(第三版的 pipeline/bold_log.json 只读保留)。',
    bdFwRow: '记录 {0} 周:{1} 次中 {2},共识预计 {3},我们预计 {4}{5}。', bdFwP: ',多出 {0}(区间 {1} 到 {2},p {3})',
    bdFwGap: '简单规则同期命中 {0}(共识预计 {1}),比它多出的 p {2}。', bdFwClean: '去掉 {3} 次没出场:{0} 次中 {1},共识预计 {2}。',
    bdFwNone: '还没有计过分的记录周。', bdFwPend: '{0} 等待全部比赛的数据统计。', bdFwLate: '{0} 这一边来不及在开球前写入记录,不计入。', bdFwVoid: '{0} 次因球队那周没有比赛而作废。', bdFwRe: '另有 {0} 周没有赛前记录,按规则事后重算:{1} 次中 {2},共识预计 {3}(不算干净检验)。',
    bdLastT: '第 {0} 周 · 结果', bdLast_late: '来不及在开球前写入记录', bdVoid: '比赛没有进行,作废', bdLast_back: '回测:规则当时还不存在,按规则事后重算(概率只用更早几周拟合)', bdLast_log: '赛前写入记录的名单', bdLast_rerun: '这一周没有赛前记录,按规则事后重算(不算干净检验)',
    bdLH1: '名次', bdLH2: '概率 · 我们 / 共识', bdBoomS: '爆发', bdBustS: '哑火', bdNs: '没出场',
    nbHits: '命中', bdTryH: '共识预计 → 实际命中', bdTryN: '指标列:按共识隐含概率应该命中的次数 → 实际命中次数(样本是判断或标记的人次)。各条研究线的事件定义略有不同,见每条说明。这些是手工记录,不随每日更新重算;上面的战绩会重算。',
    bdTryT: '试过的方法', bdTryS0: '{0} 行 · 窗口见指标列', bdTryS: '前五行是大胆预测规则本身(第一到第四版,在 2024 到 2026 第 13 周上事后回测;只有第一版是先写好规则再看结果的)· 后五行是研究线和一个预先写下的检验,各由独立复核者在 2026 年的留出周上只跑一次 · 每行的窗口写在指标列',
    bdMT: '方法与限制',
    bdM1: '<b>名单规则(第四版,{0}起冻结)。</b>可首发线:共识在本位置排第 {1} 名以内(TE 第 {2})。<b>爆发</b>只从线外、共识至少 {3} 分、没有被列为缺阵或大概率缺阵的人里挑,读收缩前的结构模型:模型给的爆发概率至少 {7},且高于共识隐含概率,按两者之差取前 {5} 名。<b>哑火</b>只从线内挑,读“我们的数字”= 公布的预测减去专家排名那一层({6}):比共识低至少 {4} 分,且我们的哑火概率高于共识隐含概率,按差距取前 {5} 名。两边读的数字不同,是因为回测里收缩前的模型挑爆发有信号、概率也大致校准,用它挑哑火却没有(挑出的人实际得分和同等共识的人一样),公布数字挑哑火有。',
    bdM2: '<b>概率怎么来的。</b>每个位置一条逻辑回归(L2,λ = {0}),输入是标准化的预测分数和它的平方,只用更早几周已有结果的数据拟合;同一套方法分别读共识、收缩前的模型和公布数字,所以几个概率的差别只来自读的是哪个预测。',
    bdM3: '<b>理由不是原因。</b>每个人下面的一两条“理由”说明我们的数字为什么和共识不同(模型部分按目标、冲球、达阵、效率中最大的一项命名,再加因子层或战术层),或者补充一个赛前事实。它们不是被证明的原因。',
    bdM1e0: '本周专家排名页面还太薄,不足以使用,这一层为 0,所以两者相同', bdM1e1: '本周这一层不为 0,卡片上另外标出公布数字',
    bdM4: '<b>重复和同场。</b>同一个人可能连续多周入选(回测里入选最多的是 {0}:作为{1}判断出现 {2} 次,中 {3} 次,共识预计 {4} 次);两个判断可能在同一场比赛,一场比赛就能左右一周的结果。和信心榜、“点名”等名单重叠的判断不算额外证据:它们大多来自同一个信号。',
    bdM5: '<b>时间。</b>本周名单用的是周中下载的共识和当时的伤病标签;开球前的最新消息可能把共识推向我们,也可能推离我们。历史回测用的是开球前最后的共识,周中与开球前的差别还没有办法测。名单在本周第一次构建时写入记录文件,提交到代码库后才算记录(没有提交的周之后按规则事后重算,不算干净检验);已经开球的比赛里的人不会再被补进记录。{0}',
    bdThu0: '周四的 {0} 里没有入选的人{1}。', bdThuAt: ';名单在它开球前写入记录', bdThu1: '周四的 {0} 里有 {1};名单{2}于它开球前写入记录。', bdThuNo: '没有',
    bdM6: '<b>已知的前视偏差。</b>历史数据里的四分卫是实际首发,赛前并不总能知道:去掉球队换了 QB 的判断后,爆发多出的命中从 {0} 降到 {1},哑火从 {2} 降到 {3}。2026 第 1–13 周的共识是事后(2026-12-09)才下载的,无法核实它们就是赛前最后的版本。2024–25 也被用来调过模型参数,所以那两年对参数来说是样本内。',
    bdMissing: '这一次数据更新没有生成大胆预测(流水线的这一步失败了,不影响预测本身)。',
    bdClaimB: '本周冲进 {0} 前 {1}', bdClaimU: '本周跌出 {0} 前 {1}', bdCutB: '{0} 第 {1} 名通常约 {2} 分', bdCutU: '{0} 第 {1} 名通常只有约 {2} 分', bdLineB: '模型 <b>{0}</b> 分({1} 第 {2})· 共识 {3} 分({1} 第 {4})', bdLineU: '我们 <b>{0}</b> 分({1} 第 {2})· 共识 {3} 分({1} 第 {4})', bdNoneB: '这一周没有人符合规则(模型给的爆发概率至少 {0},且高于共识)。', bdNoneU: '这一周没有人符合规则(公布数字比共识低至少 {0} 分,且我们的哑火概率高于共识)。', bdGapU: '低 {0} 分', bdPp: '概率高 {0} 个百分点', bdTieB: '概率差、模型概率、共识分数、球员编号', bdTieU: '分歧、原始模型分歧、共识分数、球员编号', bdNo26: '今年还没有比共识说中得多。', bdHi26: '今年模型的概率偏高,卡上的概率要打折看。', bdWrNo: ',没有优势', bdV3: '<b>第三版存档。</b>第三版在 {0} 写入记录的第 {1} 周名单照样计分,不并入上面的记录:爆发 {2};哑火 {3}{4}。', bdV3Hit: '中 {0}/{1}', bdV3Pend: '待计分', bdSame4: '(和第四版相同)', bdSep: '、', bdOdds: '我们的看法:约 {0} 次里中 1 次',
    cardBd_boom: '大胆预测 · 爆发:进 {2} 前 {3} · 我们 {0} / 共识 {1}', cardBd_bust: '大胆预测 · 哑火:跌出 {2} 前 {3} · 我们 {0} / 共识 {1}',
  });
  Object.assign(L.en, {
    bold: 'Bold takes',
    bdT: 'Week {0} <mark>bold takes</mark>',
    bdP: 'Not a ±1-point nudge but a plain call: who jumps to the top of the position, who drops out of the start tier. <b>Booms</b> read our structural model before shrinkage: the published projection pulls the model toward the consensus: this week it keeps 0.55 of the model-consensus gap, clipped to ±3 points first, so the model part can move the number at most about 1.65 points from the consensus (both settings are refit each week on earlier weeks, and the factor and tactics layers are added on top), which is why the last version\'s boom cards nearly all said “+1.5 to +1.65”; here it is not pulled. <b>Busts</b> read our published number. Each card says what has to happen, our chance and the consensus chance. The price of bold: most single calls miss; the aim is more hits than the consensus expects. The backtest did that, but 2024-25 was also used to tune the model\'s settings, so it is in-sample for the model; in 2026, the only clean past window, the boom side did not. So the forward record, written before kickoff, decides. None of this moves the published projection. {0} {1}',
    bdCons: 'The consensus this list used was downloaded {0}.', bdConsNow: 'The consensus this list used was downloaded {0}; this build\'s consensus was downloaded {1} and is used only for the “on the latest numbers” notes.',
    bdLog_git: 'This list was put on record {0} and committed to the repository {1}; the takes in it are not changed afterwards.', bdLog_git0: 'This list was put on record {0} and is committed to the repository (this copy cannot see when it was first committed); the takes in it are not changed afterwards.', bdLogGap: ' The simple-rule picks it is compared against were added later, once, at {0}{1}.', bdLogGapB: ', before the week\'s first kickoff',
    bdLog_file: 'This list was written to the record file {0} but is not committed to the repository yet: the daily refresh rebuilds from a clean copy and writes it again, so its time and picks can still change; it is not frozen yet.',
    bdLog_new: 'This build wrote this list to the record file {0}; it is not committed to the repository yet, so the next daily refresh writes it again and its time and picks can still change; it is not frozen yet.',
    bdLog_unreadable: 'The record file could not be read, so this build neither wrote nor overwrote it; this list is not on record.', bdLog_off: 'This is a rebuild of a chosen week, which never writes the record; this list is not on record.',
    bdLog_thin: 'This build\'s consensus pull is incomplete ({0}), so nothing was written; this list is not on record.', bdLog_late: 'The games have already started, too late to go on record before kickoff; this list is not on record.',
    bdK0: 'Forward record (hits / takes) · since {0} · the only clean test{1}', bdPend: ' · {0} pending', bdPendNo: ' · this week\'s list is not committed yet, not counted',
    bdK1: 'Boom backtest hits · consensus expected {0} · model expected {1} · chosen after the fact', bdK2: 'Bust backtest hits · consensus expected {0} · chosen after the fact', bdK3: 'of which 2026 booms · consensus expected {0} · model expected {1}',
    bdBoomH: 'Boom: into the top', bdBustH: 'Bust: out of the start tier',
    bdEvB: 'Hit = finishes top 12 WR / RB or top 6 TE this week (PPR); a no-show counts as a miss · picked only from players the consensus has outside the start tier',
    bdEvU: 'Hit = finishes outside the top 36 WR / RB or top 18 TE; a no-show counts · picked only from players the consensus has inside the start tier',
    bdPo: 'we say', bdPc: 'consensus',
    bdPub: ' · published {0}',
    bdNext: 'Next in line: {0}', bdNoRec: 'game started, not on record', bdLateSide: 'Every take on this side was in a game that started before the list went on record, so this side has no record this week and is not scored; the list above is the rule\'s list now, for reference only.', bdTie: 'The third slot was tied with {0} ({1}) and broken by the rule, in order: {2}.',
    bdDiffers: 'On the latest numbers the rule would now pick {0}; the record does not change.', bdSkipped: 'Game already started, not put on record: {0}.',
    bdGone: 'no longer on the list on the latest numbers (record unchanged)', bdSame: 'same game: {0}', bdStreak: 'rule re-run: a pick {0} weeks running', bdSeas: 'rule re-run, earlier picks this season {0} · hits {1} · consensus expected {2}',
    bdF_cv_up: 'also on the conviction list (above)', bdF_cv_dn: 'also on the conviction list (below)', bdF_call: 'also a breakout CALL', bdF_rk3: 'also top 3 dud risk', bdF_ro: 'special rushing role',
    bdSideB: 'Backtest (chosen after the fact): {1} hits in {0}, consensus expected {2}, the model itself expected {3}. 2026: {5} in {4}, consensus expected {6}, model expected {7}.',
    bdSideU: 'Backtest (chosen after the fact): {1} hits in {0}, consensus expected {2}, ours {3}. 2026: {5} in {4}, consensus expected {6}. WRs: {7}.', bdWr: '{1} hits in {0} vs {2} expected',
    bw_tg: 'targets: ours {0}, consensus {1}', bw_car: 'carries: ours {0}, consensus {1}', bw_td: 'touchdowns: ours {0}, consensus {1}', bw_eff: 'yards per touch: ours {0}, consensus {1}',
    bw_model: 'model {0} pts, consensus {1}', bw_num: 'ours {0}, consensus {1}', bw_fl: 'factor layer · {0} {1} pts', bw_tac: 'tactics layer {0} pts',
    bw_gl: '{0} expected goal-line carries', bw_vac: 'teammates out: {1} share {0}', bw_ret: 'teammates back: {1} share −{0}', bw_snap: 'recent snaps {0} (longer run {1})', bw_snapdn: 'recent snaps {0} (longer run {1})',
    bw_imp: 'team implied total {0}', bw_implo: 'team implied total only {0}', bw_qbout: 'last game\'s starting QB {0}: {1}', bw_q: 'questionable this week', bw_tgS: 'target', bw_carS: 'carry',
    bdRecT: 'Backtest record', bdRecS: 'chosen after the fact · each week\'s chances are fitted only on earlier weeks · ranges are 95% week bootstrap · known look-aheads under Method and limits',
    bdPost: 'This is the fourth version, and it too was set after looking at these results. v3 read the shrunk published number for booms, whose model part can move only about 1.65 points from the consensus, so it could only pick deep long shots and say “+1.5 to +1.65”: too timid, retired (its week-14 list is still scored, see the forward record). v4 reads the model before shrinkage and ranks by how far its chance exceeds the consensus chance; the ranking and the 12% floor were picked after looking, among about 30 boom variants (about 30 bust variants were re-tested too, and v3\'s bust rule kept). So the backtest overstates what to expect; more than 210 comparisons in all, with no correction for multiple testing. The bust rule is v3\'s, unchanged.',
    bdH0: 'Window', bdH1: 'Takes', bdH2: 'Hits', bdH3: 'Cons. exp.', bdH4: 'Ours exp.', bdH5: 'Excess', bdH5r: ' (95% range)', bdH6: 'p', bdH7: 'Simple rule excess',
    bdW_dev: '2024–2025', bdW_pre: '2026 wk 1–{0}', bdW_all: 'Combined',
    bdRec1: '“Simple rule” = the same pool, the same number of picks each week, ranked by the gap alone (the model gap for booms, the published gap for busts); ties share the slot. Compared on hits above each list\'s own consensus expectation: booms {8} more than it (p {9}), busts {10} more (p {11}). “Ours exp.” = the hits the card chances expected: booms {0} vs {1} actual (2024-25 {4} vs {5}; 2026 {6} vs {7}), busts {2} vs {3}.',
    bdClean: 'Without no-shows (a no-show scores 0: a boom miss, a bust hit): boom {1} hits in {0} vs {2} expected ({3} removed); bust {5} in {4} vs {6} ({7} removed).',
    bdRec2: 'Boom: without the best 3 weeks the excess is still {0}; {1} takes were also on the conviction or CALL lists ({2} hits vs {3}), the other {4} scored {5} vs {6}. Without takes on teams that changed QB: {8} hits in {7} vs {9} (p {10}).',
    bdRec3: 'Bust: without the best 3 weeks the excess is still {0}; {1} takes were also on the conviction or top-3 dud-risk lists ({2} hits vs {3}), the other {4} scored {5} vs {6}. Without takes on teams that changed QB: {8} hits in {7} vs {9} (p {10}).',
    bdRec4: 'Across every candidate ({0} boom rows, {1} bust rows) our chances rank about as well as the consensus (AUC {2} vs {3}; {4} vs {5}): any edge sits only in the players picked, not in being more accurate overall.',
    bdRec4x: 'Exception: in {0} the {1} pool\'s log-likelihood beats the consensus by {2} (range {3} to {4}).',
    bdFwT: 'Forward record', bdFwS: 'since {0} · put on record before kickoff, scored from the box score',
    bdFw0: 'Scored three ways: against the hits the consensus expected, the hits the card chances expected, and the hits of the simple rule (the same number of players with the biggest gap, from the same pool). Only weeks put on record before kickoff count; a week with no record is re-run by the rule after the fact and listed apart, not as a clean test. A side counts as proven only after at least 30 recorded weeks with excess hits at p < 0.05 and not below the simple rule; if the excess is still negative after 30 weeks, that side is retired. Record file: pipeline/bold_log_v4.json (v3\'s pipeline/bold_log.json is kept read-only).',
    bdFwRow: 'on record {0} wk: {2} hits in {1}, consensus expected {3}, ours {4}{5}.', bdFwP: '; excess {0} (range {1} to {2}, p {3})',
    bdFwGap: 'The simple rule hit {0} over the same weeks ({1} expected); p of beating it {2}.', bdFwClean: 'Without the {3} no-shows: {1} hits in {0} vs {2}.',
    bdFwNone: 'no recorded week scored yet.', bdFwPend: '{0} awaiting every game\'s box score.', bdFwLate: '{0}: too late to go on record before kickoff, not counted.', bdFwVoid: '{0} voided because the team had no game that week.', bdFwRe: 'Plus {0} wk with no list on record, re-run after the fact: {2} hits in {1} vs {3} expected (not a clean test).',
    bdLastT: 'Week {0} · results', bdLast_late: 'too late to go on record before kickoff', bdVoid: 'game not played, void', bdLast_back: 'backtest: the rule did not exist yet; re-run after the fact (chances fitted only on earlier weeks)', bdLast_log: 'the list put on record before kickoff', bdLast_rerun: 'no list was on record this week; re-run after the fact (not a clean test)',
    bdLH1: 'Finish', bdLH2: 'Chance · ours / cons.', bdBoomS: 'Boom', bdBustS: 'Bust', bdNs: 'did not play',
    nbHits: 'hits', bdTryH: 'Consensus expected → hits', bdTryN: 'Metric column: hits the consensus-implied chances expected → actual hits (sample = flagged player-weeks). The tracks define their events slightly differently; see each entry. These entries are kept by hand and not recomputed by the daily refresh; the records above are.',
    bdTryT: 'What we tried', bdTryS0: '{0} rows · window in the metric column', bdTryS: 'the first five rows are the bold-take rule itself (v1 to v4, backtested after the fact on 2024 to 2026 wk 13; only v1 was written down before looking) · the last five are research tracks and one test written down in advance, each run once on held-out 2026 weeks by an independent verifier · each row\'s window is in the metric column',
    bdMT: 'Method and limits',
    bdM1: '<b>The rule (v4, frozen from {0}).</b> Start tier: consensus rank at the position within {1} (TE {2}). <b>Booms</b> come only from outside the tier, with a consensus of at least {3} points and not listed Out or Doubtful, and read the structural model before shrinkage: a model boom chance of at least {7}, above the consensus-implied one; the top {5} by the difference. <b>Busts</b> come only from inside the tier and read “our number” = the published projection minus the expert-ranking layer ({6}): at least {4} point below the consensus and a bust chance above the consensus-implied one; the top {5} by the gap. The two sides read different numbers because in the backtest the unshrunk model found booms, with roughly calibrated chances, but found nothing on busts (the players it picked scored like others with the same consensus), while the published number did.',
    bdM2: '<b>Where the chances come from.</b> One logistic regression per position (L2, λ = {0}) on the standardised projection and its square, fitted only on earlier weeks with known results; the same recipe reads the consensus, the unshrunk model or the published number, so the chances differ only in which projection they read.',
    bdM3: '<b>Drivers are not causes.</b> The one or two drivers under each player say why our number differs from the consensus (the model part is named by its biggest piece: targets, carries, touchdowns or efficiency; then the factor or tactics layer) or add one pre-game fact. They are not proven causes.',
    bdM1e0: 'this week the expert-ranking page is still too thin to use, so that layer is 0 and the two are equal', bdM1e1: 'this week that layer is not 0, and the cards show the published number too',
    bdM4: '<b>Repeats and shared games.</b> A player can be picked week after week (the most-picked player in the backtest is {0}: a {1} take {2} times, {3} hits vs {4} expected), and two takes can share a game, so one game can swing a week. Takes that are also on the conviction or breakout lists are not extra evidence: those lists mostly come from the same signal.',
    bdM5: '<b>Timing.</b> This week\'s list uses the midweek consensus and the injury tags of the time; late news can move the consensus toward us or away from us. The backtest uses the last consensus before kickoff, and the midweek-to-kickoff difference cannot be measured yet. The list is written to the record file at the first build of the week and counts as on record only once committed to the repository (an uncommitted week is later re-run by the rule and is not a clean test); players in games that have started are never added. {0}',
    bdThu0: 'No take is in Thursday\'s {0} game{1}.', bdThuAt: '; the list went on record before its kickoff', bdThu1: 'Thursday\'s {0} game has {1}; the list was {2}put on record before its kickoff.', bdThuNo: 'not ',
    bdM6: '<b>Known look-aheads.</b> History knows the actual starting QB, which is not always known before the game: without takes on teams that changed QB, the boom excess drops from {0} to {1} and the bust excess from {2} to {3}. The 2026 wk 1–13 consensus was downloaded after the fact (2026-12-09), so we cannot verify it is the last pre-game version. 2024-25 was also used to tune model settings, so those two years are in-sample for the settings.',
    bdMissing: 'This refresh produced no bold takes (that pipeline step failed; the projections are unaffected).',
    bdClaimB: 'Finishes top {1} {0} this week', bdClaimU: 'Drops out of the top {1} {0} this week', bdCutB: '{0}{1} usually scores about {2}', bdCutU: '{0}{1} usually scores only about {2}', bdLineB: 'Model <b>{0}</b> pts ({1}{2}) · consensus {3} pts ({1}{4})', bdLineU: 'Ours <b>{0}</b> pts ({1}{2}) · consensus {3} pts ({1}{4})', bdNoneB: 'No player meets the rule this week (a model boom chance of at least {0}, above the consensus one).', bdNoneU: 'No player meets the rule this week (a published number at least {0} point below the consensus and a bust chance above the consensus one).', bdGapU: '{0} pts below', bdPp: 'chance {0} points higher', bdTieB: 'chance lift, model chance, consensus points, player id', bdTieU: 'gap, raw model gap, consensus points, player id', bdNo26: ' No edge over the consensus this year yet.', bdHi26: ' The model\'s chances ran high this year: read the card chances with a discount.', bdWrNo: ', no edge', bdV3: '<b>v3 archive.</b> The week {1} list v3 put on record at {0} is still scored, apart from the record above: booms {2}; busts {3}{4}.', bdV3Hit: '{0}/{1} hit', bdV3Pend: 'pending', bdSame4: ' (the same as v4)', bdSep: ', ', bdOdds: 'our view: about 1 time in {0}',
    cardBd_boom: 'Bold call · boom: top {3} {2} · we say {0} / consensus {1}', cardBd_bust: 'Bold call · bust: out of the top {3} {2} · we say {0} / consensus {1}',
  });
  const BD = H.bold || null;
  const bdP = (p) => (p == null || !isFinite(p) ? '–' : p < 0.001 ? '<0.001' : p < 0.1 ? (+p).toFixed(3) : (+p).toFixed(2));
  const f3 = (v) => (v == null || !isFinite(v) ? '–' : (+v).toFixed(3));
  const bdTime = (s) => (s ? s.replace('T', ' ').replace('Z', '') + ' UTC' : '–');
  function bdWhy(w, pos) {
    const k = w[0], v = w.slice(1), sh = t(pos === 'RB' ? 'bw_carS' : 'bw_tgS');
    const fx = (key) => (key == null ? '–' : L[S.lang]['fx_' + key] || L.en['fx_' + key] ? t('fx_' + key) : t(key));
    let s;
    if (k === 'td') s = t('bw_td', f2(v[0]), f2(v[1]));
    else if (['tg', 'car', 'eff', 'model', 'num'].includes(k)) s = t('bw_' + k, f1(v[0]), f1(v[1]));
    else if (k === 'fl') s = t('bw_fl', esc(fx(v[0])), sg(v[1]));
    else if (k === 'tac') s = t('bw_tac', sg(v[0]));
    else if (k === 'gl') s = t('bw_gl', f2(v[0]));
    else if (k === 'vac') s = t('bw_vac', sgp(v[0]), sh);
    else if (k === 'ret') s = t('bw_ret', pct(v[0]), sh);
    else if (k === 'snap' || k === 'snapdn') s = t('bw_' + k, pct(v[0]), pct(v[1]));
    else if (k === 'imp' || k === 'implo') s = t('bw_' + k, f1(v[0]));
    else if (k === 'qbout') s = t('bw_qbout', esc(v[0] || '–'), stT(v[1]));
    else s = t('bw_' + k);
    return `<span class="rs${k === 'q' || k === 'qbout' ? ' warn' : ''}">${s}</span>`;
  }
  function bdTake(r, side, games) {
    const st = r.status_now !== undefined ? r.status_now : r.status, P = PBY.get(r.id), G = GBY.get(r.game);
    const sub = (P ? `${P.team} ${P.home ? 'vs' : '@'} ${P.opp}` : `${r.team} · ${r.opp}`) + (G ? ` · ${kick(G)}` : '');
    const tags = [];
    if (st) tags.push(`<span class="rs warn">${stT(st)}</span>`);
    if (r.rec === 0 && BD.log && BD.log.state !== 'none') tags.push(`<span class="rs warn">${t('bdNoRec')}</span>`);
    if (r.still === 0) tags.push(`<span class="rs warn">${t('bdGone')}</span>`);
    const same = (games[r.game] || []).filter((x) => x.id !== r.id);
    if (same.length) tags.push(`<span class="rs warn">${t('bdSame', same.map((x) => esc(x.name)).join(', '))}</span>`);
    if (r.streak >= 1) tags.push(`<span class="rs">${t('bdStreak', r.streak + 1)}</span>`);
    if (r.seas && r.seas[0]) tags.push(`<span class="rs">${t('bdSeas', r.seas[0], r.seas[1], f2(r.seas[2]))}</span>`);
    (r.flags || []).forEach((f) => tags.push(`<span class="rs">${t('bdF_' + f)}</span>`));
    const pub = r.pub != null && Math.abs(r.pub - r.ours) >= 0.05 ? t('bdPub', f1(r.pub)) : '';
    const R = BD.rule, cut = (side === 'boom' ? R.boom_top : R.bust_out)[r.pos], pts = R.pts && R.pts[side] ? R.pts[side][r.pos] : null;
    const claim = `<div class="btc">${t(side === 'boom' ? 'bdClaimB' : 'bdClaimU', r.pos, cut)}<small>${r.p > 0 ? t('bdOdds', Math.max(1, Math.round(1 / r.p))) : ''}${pts != null ? (r.p > 0 ? ' · ' : '') + t(side === 'boom' ? 'bdCutB' : 'bdCutU', r.pos, cut, f1(pts)) : ''}</small></div>`;
    return `<div class="bt ${side}">
      <div class="bth">${P ? `<button type="button" class="btw" data-pid="${r.id}">` : '<div class="btw">'}${avatar(pseudo(r), 52)}<span class="btn2"><b>${esc(r.name)}</b><span class="sub">${posChip(r.pos)}<span>${sub}</span></span></span>${P ? '</button>' : '</div>'}
        <div class="btp"><b>${pct(r.p, 1)}</b><span>${t('bdPo')}</span></div><div class="btp c"><b>${pct(r.pc, 1)}</b><span>${t('bdPc')}</span></div></div>
      ${claim}
      <div class="btl">${t(side === 'boom' ? 'bdLineB' : 'bdLineU', f1(r.ours), r.pos, r.orank == null ? '–' : r.orank, f1(r.cons), r.crank)}${pub}</div>
      <div class="rsc">${(r.why || []).map((w) => bdWhy(w, r.pos)).join('')}</div>
      ${tags.length ? `<div class="rsc">${tags.join('')}</div>` : ''}</div>`;
  }
  function bdSide(side, games) {
    const X = BD[side], live = X.live || [], A = X.rec.all || {}, Pw = X.rec.pre || {}, nx = X.next || [], boom = side === 'boom';
    const notes = [], kv = (k) => (boom ? t('bdPp', (k * 100).toFixed(2)) : t('bdGapU', f2(k)));
    if (nx.length) notes.push(t('bdNext', nx.map((x) => `${esc(x.name)} <span class="dim">${x.pos} · ${boom ? '' : t('bdGapU', f2(Math.abs(x.gap))) + ' · '}${t('bdPo')} ${pct(x.p, 1)} / ${t('bdPc')} ${pct(x.pc, 1)}</span>`).join('; ')));
    const lt = live[live.length - 1], same = (a, b) => a != null && b != null && Math.abs(a - b) < 1e-6;   /* keys are rounded (4 places for booms, 2 for busts) */
    if (lt && nx.length && live.length === BD.rule.k && same(lt.key, nx[0].key)) {
      const tied = nx.filter((x) => same(x.key, lt.key)).map((x) => esc(x.name));
      notes.push(t('bdTie', tied.join(t('bdSep')), kv(lt.key), t(boom ? 'bdTieB' : 'bdTieU')));
    }
    if ((X.now_differs || []).length) notes.push(t('bdDiffers', X.now_differs.map(esc).join(', ')));
    if (X.late) notes.push(`<b>${t('bdLateSide')}</b>`);
    else if ((X.skipped || []).length) notes.push(t('bdSkipped', X.skipped.map(esc).join(', ')));
    const wr = (A.by_pos || {}).WR;
    const base = boom
      ? t('bdSideB', A.n, A.hits, f1(A.exp), f1(A.exp_ours), Pw.n, Pw.hits, f1(Pw.exp), f1(Pw.exp_ours)) + (Pw.n && Pw.hits <= Pw.exp ? t('bdNo26') : '') + (Pw.n && Pw.exp_ours > 1.25 * Pw.hits ? t('bdHi26') : '')
      : t('bdSideU', A.n, A.hits, f1(A.exp), f1(A.exp_ours), Pw.n, Pw.hits, f1(Pw.exp), wr ? t('bdWr', wr[0], wr[1], f1(wr[2])) + (wr[1] <= Math.round(wr[2] * 10) / 10 ? t('bdWrNo') : '') : '–');
    return `<section class="card bds ${side}"><h3>${side === 'boom' ? '▲ ' + t('bdBoomH') : '▼ ' + t('bdBustH')}<small>${t(side === 'boom' ? 'bdEvB' : 'bdEvU')}</small></h3>
      <div class="bts">${live.map((r) => bdTake(r, side, games)).join('') || (X.late ? '' : `<div class="pad note">${boom ? t('bdNoneB', pct(BD.rule.floor, 0)) : t('bdNoneU', BD.rule.gap)}</div>`)}</div>
      <div class="pad note bdn">${notes.map((x) => `<p>${x}</p>`).join('')}<p>${base}</p></div></section>`;
  }
  function bdRecord() {
    const wk = (BD.frozen % 100) - 1;
    const row = (side, wn) => {
      const r = BD[side].rec[wn]; if (!r) return '';
      const v = r.vs || {};
      return `<tr class="static"><td>${t('bdW_' + wn, wk)}</td><td class="n">${r.n}</td><td class="n"><b>${r.hits}</b></td><td class="n">${f1(r.exp)}</td>
        <td class="n"><b class="${v.lo > 0 ? 'up' : ''}">${sg(v.ex)}</b> <span class="dim hide-s">${v.lo == null ? '' : `${sg(v.lo)} … ${sg(v.hi)}`}</span></td><td class="n">${bdP(v.p)}</td><td class="n dim hide-s">${f1(r.exp_ours)}</td><td class="n dim hide-s">${r.gap ? sg(r.gap.hits - r.gap.exp) : '–'}</td></tr>`;
    };
    const grp = (side) => `<tr class="static sub"><td colspan="8"><b class="${side === 'boom' ? 'up' : 'dn'}">${side === 'boom' ? '▲ ' + t('bdBoomS') : '▼ ' + t('bdBustS')}</b></td></tr>${['dev', 'pre', 'all'].map((w) => row(side, w)).join('')}`;
    const ln = (side) => {
      const X = BD[side], A = X.rec.all, O = X.overlap, Q = X.qbchg;
      return t(side === 'boom' ? 'bdRec2' : 'bdRec3', sg(A.wo_best3), O.on[0], O.on[1], f1(O.on[2]), O.off[0], O.off[1], f1(O.off[2]), Q.rest[0], Q.rest[1], f1(Q.rest[2]), bdP(Q.rest_vs.p));
    };
    const pb = BD.boom.pool.all, pu = BD.bust.pool.all, Ab = BD.boom.rec.all, Au = BD.bust.rec.all, cb = Ab.clean || {}, cu = Au.clean || {};
    const xs = [];
    ['boom', 'bust'].forEach((side) => ['dev', 'pre'].forEach((wn) => { const P = BD[side].pool[wn]; if (P && P.ll_lo > 0) xs.push(t('bdRec4x', t('bdW_' + wn, (BD.frozen % 100) - 1), t(side === 'boom' ? 'bdBoomS' : 'bdBustS').toLowerCase(), sg(P.ll, 2), sg(P.ll_lo, 2), sg(P.ll_hi, 2))); }));
    return `<section class="card"><h3>${t('bdRecT')}<small>${t('bdRecS')}</small></h3>
      <div class="pad cwn">${t('bdPost')}</div>
      <div class="tablebox"><table class="grid bdr"><thead><tr><th>${t('bdH0')}</th><th class="n">${t('bdH1')}</th><th class="n">${t('bdH2')}</th><th class="n">${t('bdH3')}</th><th class="n">${t('bdH5')}<span class="hide-s">${t('bdH5r')}</span></th><th class="n">${t('bdH6')}</th><th class="n hide-s">${t('bdH4')}</th><th class="n hide-s">${t('bdH7')}</th></tr></thead>
      <tbody>${grp('boom')}${grp('bust')}</tbody></table></div>
      <div class="pad note prose bdn"><p>${t('bdRec1', f1(Ab.exp_ours), Ab.hits, f1(Au.exp_ours), Au.hits, f1((BD.boom.rec.dev || {}).exp_ours), (BD.boom.rec.dev || {}).hits, f1((BD.boom.rec.pre || {}).exp_ours), (BD.boom.rec.pre || {}).hits, sg((Ab.vs_gap || {}).ex), bdP((Ab.vs_gap || {}).p), sg((Au.vs_gap || {}).ex), bdP((Au.vs_gap || {}).p))}</p><p>${t('bdClean', cb.n, cb.hits, f1(cb.exp), Ab.n - cb.n, cu.n, cu.hits, f1(cu.exp), Au.n - cu.n)}</p><p>${ln('boom')}</p><p>${ln('bust')}</p><p>${t('bdRec4', pb.rows.toLocaleString(), pu.rows.toLocaleString(), f3(pb.auc_ours), f3(pb.auc_cons), f3(pu.auc_ours), f3(pu.auc_cons))}${xs.length ? ' ' + xs.join(' ') : ''}</p></div></section>`;
  }
  function bdForward() {
    const head = `<h3>${t('bdFwT')}<small>${t('bdFwS', wkStr(BD.frozen))}</small></h3>`;
    const one = (side) => {
      const X = BD[side], F = X.fwd, Rr = X.fwd_rerun, Pn = X.fwd_pending || [], o = [];
      if (F) {
        const v = F.vs || {};
        o.push(t('bdFwRow', F.weeks, F.n, F.hits, f2(F.exp), f2(F.exp_ours), v.p == null ? '' : t('bdFwP', sg(v.ex, 2), sg(v.lo, 2), sg(v.hi, 2), bdP(v.p))));
        if (F.gap) o.push(t('bdFwGap', f2(F.gap.hits), f2(F.gap.exp), F.vs_gap && F.vs_gap.p != null ? bdP(F.vs_gap.p) : '–'));
        if (F.noshow) o.push(t('bdFwClean', F.clean.n, F.clean.hits, f2(F.clean.exp), F.noshow));
        if (F.void) o.push(t('bdFwVoid', F.void));
      } else o.push(t('bdFwNone'));
      if (Pn.length) o.push(t('bdFwPend', Pn.map((w) => wkStr(w)).join(', ')));
      if ((X.fwd_late || []).length) o.push(t('bdFwLate', X.fwd_late.map((w) => wkStr(w)).join(', ')));
      if (Rr) o.push(`<span class="dim">${t('bdFwRe', Rr.weeks, Rr.n, Rr.hits, f2(Rr.exp))}</span>`);
      return `<p><b class="${side === 'boom' ? 'up' : 'dn'}">${side === 'boom' ? '▲ ' + t('bdBoomS') : '▼ ' + t('bdBustS')}</b> ${o.join(' ')}</p>`;
    };
    const v3 = (BD.v3 || []).map((e) => {
      const lst = (side) => {
        const rows = e[side] || [], ok = rows.filter((r) => !r.void);
        const nm = rows.map((r) => esc(r.name) + (e[side + '_pending'] ? '' : r.void ? ` <span class="dim">${t('bdVoid')}</span>` : ` <span class="dim">${r.pos}${r.finish} ${mark(!!r.hit)}</span>`)).join(t('bdSep'));
        return (nm || '–') + ' · ' + (e[side + '_pending'] ? t('bdV3Pend') : t('bdV3Hit', ok.filter((r) => r.hit).length, ok.length));
      };
      const ids = (a) => (a || []).map((r) => r.id).join();
      const cur = (BD.log && BD.log.state !== 'none' && BD.week === e.tw % 100) ? ids(BD.bust.live) : null;
      return `<p class="dim">${t('bdV3', bdTime(e.at), e.tw % 100, lst('boom'), lst('bust'), cur != null && cur === ids(e.bust) ? t('bdSame4') : '')}</p>`;
    }).join('');
    return `<section class="card">${head}<div class="pad prose bdn">${one('boom')}${one('bust')}${v3}<p class="dim">${t('bdFw0')}</p></div></section>`;
  }
  function bdLast() {
    const rows = [];
    ['boom', 'bust'].forEach((side) => { const X = BD[side].last; if (X) X.takes.forEach((r) => rows.push({ ...r, side, tw: X.tw, src: X.src })); });
    if (!rows.length) return '';
    const Ls = [BD.boom.last, BD.bust.last].filter(Boolean), L0 = Ls.find((x) => x.src !== 'late') || Ls[0];
    const whoL = (r) => `<div class="whoin">${avatar(pseudo(r), 44)}<div><b>${esc(r.name)}</b><div class="sub">${posChip(r.pos)}<span>${r.team} · ${r.opp}</span></div></div></div>`;
    const row = (r) => `${trOf(r)}<td><b class="${r.side === 'boom' ? 'up' : 'dn'}">${r.side === 'boom' ? '▲' : '▼'}</b></td><td class="who">${whoL(r)}</td><td class="n hide-s">${f1(r.cons)}</td><td class="n hide-s">${f1(r.ours)}</td><td class="n hide-s">${pct(r.p, 1)} <span class="dim">/ ${pct(r.pc, 1)}</span></td>
      ${r.void ? `<td class="n" colspan="2"><span class="dim">${t('bdVoid')}</span></td>` : `<td class="n"><b>${f1(r.act)}</b>${r.noshow ? ` <span class="dim">${t('bdNs')}</span>` : ''}</td><td class="n nw">${r.pos}${r.finish} ${mark(!!r.hit)}</td>`}</tr>`;
    const hits = (s) => rows.filter((r) => r.side === s && r.hit && !r.void).length, n = (s) => rows.filter((r) => r.side === s && !r.void).length;
    return `<section class="card"><h3>${t('bdLastT', wkOf(L0.tw))}<small>${t('bdLast_' + L0.src)} · ▲ ${hits('boom')}/${n('boom')} · ▼ ${hits('bust')}/${n('bust')}</small></h3>
      <div class="tablebox"><table class="grid bdl"><thead><tr><th></th><th>${t('player')}</th><th class="n hide-s">${t('clCons')}</th><th class="n hide-s">${t('clOurs')}</th><th class="n hide-s">${t('bdLH2')}</th><th class="n">${t('actual')}</th><th class="n">${t('bdLH1')}</th></tr></thead><tbody>${rows.map(row).join('')}</tbody></table></div></section>`;
  }
  function bdMost() {
    const c = ['boom', 'bust'].map((side) => [side, ((BD[side].rec.all || {}).most || [])[0]]).filter((x) => x[1]).sort((a, b) => b[1][1] - a[1][1])[0];
    if (!c) return t('bdM4', '–', '', 0, 0, '–');
    const [side, m] = c;
    return t('bdM4', esc(m[0]), t(side === 'boom' ? 'bdBoomS' : 'bdBustS').toLowerCase(), m[1], m[2], f1(m[3]));
  }
  function bdThu() {
    const at = BD.log && BD.log.at, takes = ['boom', 'bust'].flatMap((s) => BD[s].live || []);
    return H.games.filter((g) => g.day === 'Thursday').map((g) => {
      const nm = `${g.away} @ ${g.home}`, ins = takes.filter((r) => r.game === g.id);
      const before = at && Date.parse(at.replace('Z', ':00Z')) < Date.parse(g.kickoff) && ins.every((r) => r.rec === 1);
      if (!ins.length) return t('bdThu0', nm, before && BD.log.state === 'git' ? t('bdThuAt') : '');
      return t('bdThu1', nm, ins.map((r) => esc(r.name)).join(', '), before && BD.log.state === 'git' ? '' : t('bdThuNo'));
    }).join(' ');
  }
  function bdMethod() {
    const R = BD.rule;
    return `<section class="card"><h3>${t('bdMT')}</h3><div class="pad prose bdm">
      <p>${t('bdM1', wkStr(BD.frozen), R.tier.WR, R.tier.TE, f1(R.c_floor), R.gap, R.k, t(H.players.some((p) => p.ecr && p.ecr.adj) ? 'bdM1e1' : 'bdM1e0'), pct(R.floor, 0))}</p><p>${t('bdM2', R.lam)}</p><p>${t('bdM3')}</p>
      <p>${bdMost()}</p><p>${t('bdM5', bdThu())}</p><p>${t('bdM6', sg(BD.boom.rec.all.vs.ex, 1), sg(BD.boom.qbchg.rest_vs.ex, 1), sg(BD.bust.rec.all.vs.ex, 1), sg(BD.bust.qbchg.rest_vs.ex, 1))}</p></div></section>`;
  }
  function bdRecLine() {
    const lg = BD.log || {}, st = lg.state;
    const ga = lg.gap_at && lg.gap_at !== lg.at ? Date.parse(lg.gap_at.replace('Z', ':00Z')) : NaN;
    const ks = H.games.map((g) => Date.parse(g.kickoff)).filter((x) => !isNaN(x)), first = ks.length ? Math.min(...ks) : -Infinity;   // no kickoff data: claim nothing
    const gap = isNaN(ga) ? '' : t('bdLogGap', bdTime(lg.gap_at), ga < first ? t('bdLogGapB') : '');
    if (st === 'git') return (lg.git_at ? t('bdLog_git', bdTime(lg.at), bdTime(lg.git_at)) : t('bdLog_git0', bdTime(lg.at))) + gap;
    if (st === 'file' || st === 'new') return t('bdLog_' + st, bdTime(lg.at)) + gap;
    if (st === 'none') return t('bdLog_' + (lg.reason || 'late'), (lg.thin || []).join(' / '));
    return '';
  }
  function renderBold() {
    const m = H.meta;
    if (!BD || !BD.boom || !BD.bust) { app.innerHTML = pageHero(t('bdT', m.week), t('bdMissing')); return; }
    const games = {};
    ['boom', 'bust'].forEach((s) => (BD[s].live || []).forEach((r) => { (games[r.game] = games[r.game] || []).push(r); }));
    const B = BD.boom.rec.all, U = BD.bust.rec.all, Pb = BD.boom.rec.pre || {}, fb = BD.boom.fwd, fu = BD.bust.fwd;
    const sum = (k) => (fb ? fb[k] : 0) + (fu ? fu[k] : 0);
    const git = BD.log && BD.log.state === 'git', cur = ['boom', 'bust'].reduce((a, s) => a + (BD[s].live || []).filter((r) => r.rec === 1).length, 0);
    const pend = (git ? cur : 0) + ['boom', 'bust'].reduce((a, s) => a + (BD[s].fwd_weeks || []).filter((w) => w.src === 'pending' && w.of === 'log').reduce((b, w) => b + w.takes.length, 0), 0);
    const stats = `<div class="pstats"><span><b>${sum('hits')}/${sum('n')}</b>${t('bdK0', wkStr(BD.frozen), (pend ? t('bdPend', pend) : '') + (!git && cur ? t('bdPendNo') : ''))}</span><span><b>${B.hits}/${B.n}</b>${t('bdK1', f1(B.exp), f1(B.exp_ours))}</span><span><b>${U.hits}/${U.n}</b>${t('bdK2', f1(U.exp))}</span>${Pb.n ? `<span><b>${Pb.hits}/${Pb.n}</b>${t('bdK3', f1(Pb.exp), f1(Pb.exp_ours))}</span>` : ''}</div>`;
    const cons = BD.cons_now && BD.cons_now !== BD.cons_at ? t('bdConsNow', bdTime(BD.cons_at), bdTime(BD.cons_now)) : t('bdCons', bdTime(BD.cons_at));
    app.innerHTML = `${pageHero(t('bdT', BD.week), t('bdP', cons, bdRecLine()) + stats)}
      <div class="stack"><div class="g2 bdpair">${bdSide('boom', games)}${bdSide('bust', games)}</div>
        ${bdLast()}${bdForward()}
        ${bdRecord()}${notebookBlock('bd_')}${bdMethod()}</div>`;
  }
  /* ================================================================== weekly scorecard
     Every week: what we published, what the consensus said, what each player scored.  Rows and per-week numbers come from
     pipeline/weekly.py; the archived weeks are the numbers the site showed before kickoff, the others a walk-forward re-run. */
  Object.assign(L.zh, {
    weekly: '每周对账',
    wkT: '第 {0} 周 <mark>对账</mark>',
    wkP: '每周比赛打完,把三样东西放在一起:<b>我们公布的预测</b>、<b>共识预测</b>(外部专家的平均)和<b>实际得分</b>。看谁平均差得更少。全部按 PPR 计分,只算 QB / RB / WR / TE,只算上场了、且至少一方预测 5 分以上的人。',
    wkK1: '本周平均误差 · 共识 {0}', wkK2: '本周更接近的人 · 我们 / 共识', wkK3: '本季 {0} 个打完的周 · 我们更准的周', wkK4: '本季平均误差 · 共识 {0}',
    wkLive: '本周还有比赛没打完:只算已经打完的比赛,不计入本季合计。',
    wkSeasonT: '本季逐周', wkSeasonS: '柱子向上 = 这一周我们平均误差更小 · 点柱子或周数切换',
    wkTip: '第 {0} 周 · {1} 人\n我们 {2}\n共识 {3}',
    wkH_w: '周', wkH_n: '人数', wkH_o: '我们误差', wkH_c: '共识误差', wkH_d: '差', wkH_who: '谁更准', wkH_cl: '更接近的人 · 我们 / 共识', wkH_src: '数字来源',
    wkUs: '我们', wkThem: '共识', wkTie: '平', wkLiveTag: '进行中', wkPend: '未打完', wkThemS: '共识',
    wkHitH: '命中率 · 我们 / 共识', wkHitB: '命中 = 预测和实际相差不超过', wkHitU: '{0} 分', wkHitTot: '本季合计(打完的周)', wkTot: '本季',
    wkK5: '本季命中率(±{0} 分)· 共识 {1}', wkHitTip: '误差不超过 {0} 分算命中',
    wkHitNote: '命中率:打完的 {0} 周里,我们 {1},共识 {2}(相差 {3},约 {4} 个标准误)。只有一方命中的人:我们 {5} 人,共识 {6} 人。两边的数字大多只差 1 分以内,通常一起命中、一起落空,所以命中率天然接近;我们平均误差上的优势主要来自少犯大错,而不是多命中。', wkMob: '手机上只显示主要列;横屏或电脑上可以看到每人误差和 80% 区间。',
    wkSrc1: '赛前发布', wkSrc0: '回测重算', wkSrcMix: '{0} 人赛前发布,其余回测重算',
    wkSum: '本季打完的 {0} 周里,我们 {1} 周更准、共识 {2} 周更准{3}。按人数加权的平均误差:我们 {4},共识 {5}。',
    wkSumT: ',{0} 周持平',
    wkWkT: '第 {0} 周 · 细看', wkWkS: '{0} 人',
    wkT1: '平均误差', wkT1s: '我们 · 共识 {0}', wkT2: '更接近的人', wkT2s: '我们 {0} · 共识 {1} · 平 {2}', wkT3: '误差 {0} 分以内', wkT3s: '我们 · 共识 {0}',
    wkT4: '平均偏差(实际 − 预测)', wkT4s: '我们 · 共识 {0} · 正数 = 实际比预测高', wkT5: '80% 区间命中', wkT5s: '{0} 人 · 理想是 80%', wkT5n: '回测周没有存区间',
    wkSrcNote1: '这一周的数字是网站在开球前公布的原样,存档于 {0}(每场比赛取开球前最后一次写入存档的构建)。',
    wkSrcNote0: '这一周没有赛前存档:数字是回测重算的,即同一条流水线只用当周之前已知的数据重新跑一遍。它接近当时网站显示的数字,但不完全相同(后来的伤病消息、最终的共识)。',
    wkSrcNoteMix: '这一周 {0} 人用开球前的存档(存档于 {1}),其余 {2} 人用回测重算。',
    wkPosT: '按位置', wkPosS: '平均误差 · 我们 / 共识',
    wkPH: '位置 · 人数(本周 / 本季)', wkPW: '本周', wkPS: '本季(打完的周)',
    wkAll: '全部', wkSort: '排序', wkS_proj: '我们的预测', wkS_act: '实际得分', wkS_err: '我们差得最多', wkS_win: '我们赢得最多', wkS_lose: '共识赢得最多',
    wkC_p: '球员', wkC_o: '我们', wkC_c: '共识', wkC_a: '实际', wkC_eo: '我们差', wkC_ec: '共识差', wkC_who: '更接近', wkC_r: '80% 区间',
    wkIn: '在区间内', wkAbove: '高于区间', wkBelow: '低于区间', wkMore: '再显示 {0} 人', wkNone: '没有符合条件的人。',
    wkNoData: '还没有可以对账的周。',
    wkMT: '怎么读这一页',
    wkM1: '<b>平均误差</b> = 每个人 |预测 − 实际| 的平均。越小越准。一周里两边相差 0.1 分以内基本是噪声:单周只有一两百人,一两场意外比赛就能左右结果;要看很多周的累积。',
    wkM2: '<b>两种来源,分开标明。</b>“赛前发布”是网站在开球前实际显示的数字,每次构建把还没开球的比赛写进存档文件(pipeline/proj_archive.json),开球后不再改动;从第 14 周开始有存档。更早的周没有存档,用“回测重算”:同一条流水线只用当时已知的数据重新跑。两者接近但不相同,所以不混在一起说。',
    wkM3: '<b>谁算进来。</b>上场了、有共识预测、且我们或共识至少一方预测 5 分以上的 QB / RB / WR / TE;“模型与回测”页的基准按收缩前的模型(而不是公布数字)满 5 分选人,会多出一些模型看好、实际低分的人,所以同一周那边的误差两边都低约 0.1;这一页由被比较的两方共同决定谁算进来,更公平。存档周里,赛前没上网站名单的人(比如赛前才升上来的替补)不算;回测周没有这个限制。没出场的人不算:他们在两边都是预测落空,但不是同一种错误。',
    wkM4: '<b>80% 区间。</b>我们给每个人一个 10% 到 90% 分位的区间;准的话,大约 80% 的人落在里面,10% 高于、10% 低于。只有存档周有这一项。',
  });
  Object.assign(L.en, {
    weekly: 'Weekly check',
    wkT: 'Week {0} <mark>check</mark>',
    wkP: 'After every week, three numbers side by side: <b>our published projection</b>, <b>the consensus</b> (the average outside projection) and <b>what the player actually scored</b>. Whoever misses by less on average wins the week. PPR scoring, QB / RB / WR / TE only, players who played and were projected 5+ by either side.',
    wkK1: 'Mean error this week · consensus {0}', wkK2: 'Closer players this week · us / consensus', wkK3: 'Of {0} finished weeks this season · weeks we were closer', wkK4: 'Season mean error · consensus {0}',
    wkLive: 'Games still to play this week: only finished games count, and the week is left out of the season totals.',
    wkSeasonT: 'Season by week', wkSeasonS: 'A bar above the line = we missed by less that week · click a bar or a week to open it',
    wkTip: 'Week {0} · {1} players\nUs {2}\nConsensus {3}',
    wkH_w: 'Wk', wkH_n: 'Players', wkH_o: 'Our error', wkH_c: 'Cons. error', wkH_d: 'Gap', wkH_who: 'Closer', wkH_cl: 'Closer players · us / cons.', wkH_src: 'Numbers from',
    wkUs: 'Us', wkThem: 'Consensus', wkTie: 'Tie', wkLiveTag: 'in progress', wkPend: 'not done', wkThemS: 'Cons.',
    wkHitH: 'Hit rate · us / cons.', wkHitB: 'A hit = projection within', wkHitU: '{0} pts', wkHitTot: 'Season (finished weeks)', wkTot: 'Season',
    wkK5: 'Season hit rate (±{0} pts) · consensus {1}', wkHitTip: 'a miss of {0} points or less is a hit',
    wkHitNote: 'Hit rate over the {0} finished weeks: us {1}, consensus {2} (a gap of {3}, about {4} standard errors). Players only one side hit: us {5}, consensus {6}. The two numbers are usually within a point of each other, so they mostly hit and miss together and the rates are close by nature; our lower mean error comes mostly from fewer big misses, not from more hits.', wkMob: 'On a phone only the main columns show; turn it sideways or use a computer for each miss and the 80% range.',
    wkSrc1: 'published pre-game', wkSrc0: 're-run', wkSrcMix: '{0} published pre-game, rest re-run',
    wkSum: 'Of {0} finished weeks this season we were closer in {1}, the consensus in {2}{3}. Mean error weighted by players: us {4}, consensus {5}.',
    wkSumT: ', {0} tied',
    wkWkT: 'Week {0} · up close', wkWkS: '{0} players',
    wkT1: 'Mean error', wkT1s: 'us · consensus {0}', wkT2: 'Closer players', wkT2s: 'us {0} · consensus {1} · tied {2}', wkT3: 'Within {0} points', wkT3s: 'us · consensus {0}',
    wkT4: 'Mean bias (actual − projection)', wkT4s: 'us · consensus {0} · positive = scored more than projected', wkT5: 'Inside the 80% range', wkT5s: '{0} players · 80% is right', wkT5n: 're-run weeks kept no range',
    wkSrcNote1: 'These are the numbers the site showed before kickoff, archived {0} (each game keeps the last archived build before its kickoff).',
    wkSrcNote0: 'No pre-game archive for this week: the numbers are a re-run, the same pipeline fed only what was known before the week. Close to what the site showed, not identical (later injury news, the final consensus).',
    wkSrcNoteMix: 'This week {0} players use the pre-game archive ({1}), the other {2} a re-run.',
    wkPosT: 'By position', wkPosS: 'mean error · us / consensus',
    wkPH: 'Pos · players (week / season)', wkPW: 'Week', wkPS: 'Season, finished weeks',
    wkAll: 'All', wkSort: 'Sort', wkS_proj: 'Our projection', wkS_act: 'Actual points', wkS_err: 'Our biggest misses', wkS_win: 'We won by most', wkS_lose: 'Consensus won by most',
    wkC_p: 'Player', wkC_o: 'Us', wkC_c: 'Cons.', wkC_a: 'Actual', wkC_eo: 'Our miss', wkC_ec: 'Cons. miss', wkC_who: 'Closer', wkC_r: '80% range',
    wkIn: 'inside', wkAbove: 'above', wkBelow: 'below', wkMore: 'Show {0} more', wkNone: 'No players match.',
    wkNoData: 'No week to check yet.',
    wkMT: 'How to read this page',
    wkM1: '<b>Mean error</b> = the average of |projection − actual| per player. Smaller is better. A gap under 0.1 in one week is mostly noise: a week is one or two hundred players and one wild game can swing it; the running total over many weeks is what counts.',
    wkM2: '<b>Two sources, kept apart.</b> “Published pre-game” is what the site actually showed before kickoff: every build writes the games not yet started into an archive file (pipeline/proj_archive.json) and a started game is never rewritten; the archive starts in week 14. Earlier weeks have no archive and use a re-run: the same pipeline fed only what was known at the time. The two are close but not the same, so they are labelled.',
    wkM3: '<b>Who counts.</b> QB / RB / WR / TE who played, had a consensus projection, and were projected 5+ by us or the consensus: the benchmark on the Model page selects on the raw model instead of the published number, which adds some low scorers only the model liked and lowers both sides’ error there by about 0.1; here the two forecasters being compared decide together who counts. In archived weeks, players missing from the site before kickoff (a late call-up, say) do not count; re-run weeks have no such limit. Players who did not play do not count: both sides missed them, but not in the same way.',
    wkM4: '<b>80% range.</b> Every player gets a 10th-to-90th percentile range; if it is right, about 80% land inside, 10% above and 10% below. Only archived weeks have it.',
  });
  const wkE = (p, a) => Math.round(Math.abs(p - a) * 1e6) / 1e6;     /* a miss, without float noise: 13.3 - 10.3 is 3 */
  function wkHits(rs, k) {                                             /* [ours, consensus, n, only ours, only consensus] */
    let o = 0, c = 0, oo = 0, oc = 0;
    rs.forEach((r) => { const a = wkE(r[5], r[7]) <= k, b = wkE(r[6], r[7]) <= k; o += a; c += b; oo += a && !b; oc += b && !a; });
    return rs.length ? [o / rs.length, c / rs.length, rs.length, oo, oc] : [null, null, 0, 0, 0];
  }
  const wkAt = (s) => (s ? s.replace('T', ' ').replace('Z', ' UTC') : '–');
  const wkSrc = (w) => (w.arch >= w.n ? t('wkSrc1') : w.arch ? t('wkSrcMix', w.arch) : t('wkSrc0'));
  function wkMae(rs) {                                                  /* [ours, consensus, n] over rows */
    if (!rs.length) return [null, null, 0];
    let o = 0, c = 0;
    rs.forEach((r) => { o += wkE(r[5], r[7]); c += wkE(r[6], r[7]); });
    return [o / rs.length, c / rs.length, rs.length];
  }
  function wkBars(weeks, sel) {
    const Wd = 640, Ht = 170, pl = 34, pr = 8, pt = 12, pb = 26, dv = weeks.map((w) => w.cons - w.ours), mx = Math.max(0.2, ...dv.map(Math.abs)) * 1.15;
    const bw = (Wd - pl - pr) / weeks.length, y0 = pt + (Ht - pt - pb) / 2, sc = (Ht - pt - pb) / 2 / mx;
    const bars = weeks.map((w, i) => {
      const v = dv[i], h = Math.abs(v) * sc, x = pl + i * bw, on = w.w === sel;
      const tip = esc(t('wkTip', w.w, w.n, w.ours.toFixed(2), w.cons.toFixed(2)) + (w.live ? '\n' + t('wkLiveTag') : ''));
      return `<g class="wkb${on ? ' on' : ''}${w.live ? ' live' : ''}" data-wk="${w.w}" data-tip="${tip}"><rect class="hit" x="${x.toFixed(1)}" y="${pt}" width="${bw.toFixed(1)}" height="${Ht - pt - pb}" fill="transparent"/>`
        + `<rect x="${(x + bw * 0.18).toFixed(1)}" y="${(v >= 0 ? y0 - h : y0).toFixed(1)}" width="${Math.max(bw * 0.64, 2).toFixed(1)}" height="${Math.max(h, 1).toFixed(1)}" rx="3" fill="${v >= 0 ? 'var(--good)' : 'var(--bad)'}"${w.live ? ' fill-opacity=".45"' : ''}/>`
        + `<text x="${(x + bw / 2).toFixed(1)}" y="${Ht - 8}" text-anchor="middle">${w.w}</text></g>`;
    }).join('');
    const tick = [mx / 1.15, 0, -mx / 1.15].map((v) => `<text x="${pl - 5}" y="${(y0 - v * sc + 3).toFixed(1)}" text-anchor="end">${sg(v, 2)}</text>`).join('');
    return `<svg class="wkbars" viewBox="0 0 ${Wd} ${Ht}" width="100%" role="img" aria-label="${esc(t('wkSeasonT'))}"><line class="gridl" x1="${pl}" x2="${Wd - pr}" y1="${y0}" y2="${y0}" style="stroke:var(--ink);opacity:.5"/>${tick}${bars}</svg>`;
  }
  function wkFocus(sel, fallback) {                                    /* a keyboard user stays where they were after a re-render */
    const e = (sel && document.querySelector(sel)) || (fallback && document.querySelector(fallback));
    if (!e) return;
    if (!e.matches('button, a, input, select')) e.tabIndex = -1;
    e.focus({ preventScroll: true });
  }
  function renderWeekly() {
    const W = H.weekly;
    if (!W || !W.weeks || !W.weeks.length) { app.innerHTML = pageHero(t('wkT', H.meta.week), t('wkNoData')); return; }
    const weeks = W.weeks, last = weeks[weeks.length - 1];
    const sel = weeks.find((w) => w.w === S.wk) || last, ss = W.season_sum;
    const done = weeks.filter((x) => !x.live), ties = done.length - ss.won - ss.lost;
    const R = W.rows.filter((r) => r[0] === sel.w), doneRows = W.rows.filter((r) => done.some((x) => x.w === r[0]));
    const K = [3, 5, 7].includes(S.wkHit) ? S.wkHit : 3, HS = wkHits(doneRows, K), HW = wkHits(R, K);
    const byW = Object.fromEntries(weeks.map((x) => [x.w, wkHits(W.rows.filter((r) => r[0] === x.w), K)]));
    const hitSe = (() => { if (!HS[2]) return null; const d = doneRows.map((r) => (wkE(r[5], r[7]) <= K) - (wkE(r[6], r[7]) <= K)), m = d.reduce((a, b) => a + b, 0) / d.length;
      return Math.sqrt(d.reduce((a, b) => a + (b - m) ** 2, 0) / (d.length - 1) / d.length); })();
    const hitPair = (h, bold = true) => (h[2] ? `<span class="${bold && h[0] > h[1] ? 'up b' : ''}">${pct(h[0], 1)}</span> / <span class="${bold && h[1] > h[0] ? 'dn b' : ''}">${pct(h[1], 1)}</span>` : '–');
    const stats = `<div class="pstats"><span><b>${f2(sel.ours)}</b>${t('wkK1', f2(sel.cons))}</span><span><b>${sel.closer[0]} / ${sel.closer[1]}</b>${t('wkK2')}</span>`
      + (done.length ? `<span><b>${ss.won} / ${done.length}</b>${t('wkK3', done.length)}</span><span><b>${f2(ss.ours)}</b>${t('wkK4', f2(ss.cons))}</span><span><b>${pct(HS[0], 1)}</b>${t('wkK5', K, pct(HS[1], 1))}</span>` : '') + '</div>';
    /* season table */
    const who = (o, c) => (o < c ? `<b class="up">${t('wkUs')}</b>` : c < o ? `<b class="dn">${t('wkThemS')}</b>` : `<span class="dim">${t('wkTie')}</span>`);
    const sRows = weeks.slice().reverse().map((x) => `<tr data-wk="${x.w}" class="${x.w === sel.w ? 'sel' : ''}"><td class="rk"><button type="button" class="wkbtn" data-wk="${x.w}" aria-pressed="${x.w === sel.w}" aria-label="${esc(t('week', x.w))}">${x.w}</button>${x.live ? ` <span class="tag q">${t('wkLiveTag')}</span>` : ''}</td><td class="n dim hide-s">${x.n}</td>
      <td class="n${x.ours < x.cons ? ' b' : ''}">${f2(x.ours)}</td><td class="n${x.cons < x.ours ? ' b' : ''}">${f2(x.cons)}</td><td class="n hide-s ${x.live ? 'dim' : x.ours < x.cons ? 'up' : x.cons < x.ours ? 'dn' : ''}">${sg(x.cons - x.ours, 2)}</td>
      <td>${x.live ? `<span class="dim">${t('wkPend')}</span>` : who(x.ours, x.cons)}</td><td class="n hide-s">${x.closer[0]} / ${x.closer[1]}</td><td class="n">${hitPair(byW[x.w], !x.live)}</td><td class="dim hide-s">${wkSrc(x)}</td></tr>`).join('');
    const cl = done.reduce((a, x) => [a[0] + x.closer[0], a[1] + x.closer[1]], [0, 0]);
    const foot = done.length ? `<tfoot><tr class="static"><td><b>${t('wkTot')}</b></td><td class="n dim hide-s">${doneRows.length}</td><td class="n"><b>${f2(ss.ours)}</b></td><td class="n">${f2(ss.cons)}</td>
      <td class="n hide-s">${sg(ss.cons - ss.ours, 2)}</td><td>${ss.won} – ${ss.lost}</td><td class="n hide-s">${cl[0]} / ${cl[1]}</td><td class="n">${hitPair(HS)}</td><td class="hide-s"></td></tr></tfoot>` : '';
    const hitBar = `<div class="bar"><span class="note">${t('wkHitB')}</span><div class="chips">${[3, 5, 7].map((k) => `<button type="button" data-wkh="${k}" aria-pressed="${k === K}">±${t('wkHitU', k)}</button>`).join('')}</div></div>`;
    const hitNote = HS[2] ? `<div class="pad note">${t('wkHitNote', done.length, pct(HS[0], 1), pct(HS[1], 1), (HS[0] - HS[1] >= 0 ? '+' : '−') + (Math.abs(HS[0] - HS[1]) * 100).toFixed(1) + (S.lang === 'zh' ? ' 个百分点' : ' percentage points'), hitSe ? Math.abs((HS[0] - HS[1]) / hitSe).toFixed(1) : '–', HS[3], HS[4])}</div>` : '';
    const sumLine = done.length ? t('wkSum', done.length, ss.won, ss.lost, ties ? t('wkSumT', ties) : '', f2(ss.ours), f2(ss.cons)) : '';
    const season = `<section class="card"><h3>${t('wkSeasonT')}<small>${t('wkSeasonS')}</small></h3><div class="pad">${wkBars(weeks, sel.w)}<div class="note">${sumLine}</div></div>${hitBar}
      <div class="tablebox"><table class="grid wkseason"><thead><tr><th>${t('wkH_w')}</th><th class="n hide-s">${t('wkH_n')}</th><th class="n">${t('wkH_o')}</th><th class="n">${t('wkH_c')}</th><th class="n hide-s">${t('wkH_d')}</th><th>${t('wkH_who')}</th><th class="n hide-s">${t('wkH_cl')}</th><th class="n" data-tip="${esc(t('wkHitTip', K))}">${t('wkHitH')} <span class="dim">±${K}</span></th><th class="hide-s">${t('wkH_src')}</th></tr></thead><tbody>${sRows}</tbody>${foot}</table></div>${hitNote}</section>`;
    /* the selected week */
    const hasR = sel.cover_n > 0;
    const tile = (b, h, s) => `<div class="kpi"><b>${b}</b><span>${h}</span><small>${s}</small></div>`;
    const tiles = `<div class="kpis wkk">${tile(f2(sel.ours), t('wkT1'), t('wkT1s', f2(sel.cons)))}${tile(`${sel.closer[0]}<i> / ${sel.closer[1]}</i>`, t('wkT2'), t('wkT2s', sel.closer[0], sel.closer[1], sel.closer[2]))}
      ${tile(pct(HW[0]), t('wkT3', K), t('wkT3s', pct(HW[1])))}${tile(sg(sel.bias, 2), t('wkT4'), t('wkT4s', sg(sel.bias_c, 2)))}
      ${tile(hasR ? pct(sel.cover) : '–', t('wkT5'), hasR ? t('wkT5s', sel.cover_n) : t('wkT5n'))}</div>`;
    const at = sel.at ? (sel.at[0] === sel.at[1] ? wkAt(sel.at[0]) : `${wkAt(sel.at[0])} – ${wkAt(sel.at[1])}`) : '–';
    const src = sel.arch >= sel.n ? t('wkSrcNote1', at) : sel.arch ? t('wkSrcNoteMix', sel.arch, at, sel.n - sel.arch) : t('wkSrcNote0');
    /* by position: this week and the finished weeks */
    const posRows = ['QB', 'RB', 'WR', 'TE'].map((p) => {
      const a = wkMae(R.filter((r) => r[2] === p)), b = wkMae(doneRows.filter((r) => r[2] === p));
      const cell = (m) => (m[2] ? `<td class="n${m[0] < m[1] ? ' up' : ''}"><b>${f2(m[0])}</b></td><td class="n${m[1] < m[0] ? ' dn' : ''}">${f2(m[1])}</td>` : '<td class="n">–</td><td class="n">–</td>');
      return `<tr><td>${posChip(p)} <small class="dim">${a[2]} / ${b[2]}</small></td>${cell(a)}${cell(b)}</tr>`;
    }).join('');
    const posT = `<section class="card"><h3>${t('wkPosT')}<small>${t('wkPosS')}</small></h3><div class="tablebox"><table class="mini wkpos"><thead><tr><th rowspan="2">${t('wkPH')}</th><th colspan="2" class="grp wkcs">${t('wkPW')} · ${sel.w}</th><th colspan="2" class="grp wkcs">${t('wkPS')}</th></tr>
      <tr><th>${t('wkUs')}</th><th>${t('wkThem')}</th><th>${t('wkUs')}</th><th>${t('wkThem')}</th></tr></thead><tbody>${posRows}</tbody></table></div></section>`;
    /* player table */
    const q = (S.wkQ || '').toLowerCase().trim();
    let P = R.filter((r) => (S.wkPos === 'ALL' || r[2] === S.wkPos) && (!q || r[1].toLowerCase().includes(q) || r[3].toLowerCase() === q));
    const eo = (r) => wkE(r[5], r[7]), ec = (r) => wkE(r[6], r[7]);
    const key = { proj: (r) => -r[5], act: (r) => -r[7], err: (r) => -eo(r), win: (r) => eo(r) - ec(r), lose: (r) => ec(r) - eo(r) }[S.wkSort] || ((r) => -r[5]);
    P = P.slice().sort((a, b) => key(a) - key(b) || b[5] - a[5]);
    const shown = P.slice(0, S.wkLim);
    const rng = (r) => {
      if (r[8] == null || r[9] == null) return '<td class="n dim hide-s">–</td>';
      const k = r[7] > r[9] + 1e-6 ? 'wkAbove' : r[7] < r[8] - 1e-6 ? 'wkBelow' : 'wkIn', m = k === 'wkIn' ? '✓' : k === 'wkAbove' ? '↑' : '↓';
      return `<td class="n hide-s"><span class="dim">${f1(r[8])}–${f1(r[9])}</span> <b class="${k === 'wkIn' ? 'up' : 'dn'}" title="${t(k)}" aria-label="${t(k)}">${m}</b></td>`;
    };
    const body = shown.map((r) => { const a = eo(r), c = ec(r);
      return `<tr class="static"><td class="who"><span class="tmc">${badge(r[3], 24)}<b>${esc(r[1])}</b> <span class="dim">${posChip(r[2])} <span class="hide-s">${r[3]} vs ${r[4]}</span></span></span></td>
        <td class="n"><b>${f1(r[5])}</b></td><td class="n">${f1(r[6])}</td><td class="n"><b>${f1(r[7])}</b></td>
        <td class="n hide-s${a < c ? ' up b' : ''}">${f1(a)}${a <= K ? ' <span class="hit" title="' + esc(t('wkHitTip', K)) + '">✓</span>' : ''}</td><td class="n hide-s${c < a ? ' dn b' : ''}">${f1(c)}${c <= K ? ' <span class="hit" title="' + esc(t('wkHitTip', K)) + '">✓</span>' : ''}</td><td>${who(a, c)}</td>${hasR ? rng(r) : ''}</tr>`; }).join('');
    const more = P.length > shown.length ? `<div class="pad" style="text-align:center"><button type="button" class="btn alt" id="wkMore">${t('wkMore', Math.min(40, P.length - shown.length))}</button></div>` : '';
    const sorts = ['proj', 'act', 'err', 'win', 'lose'].map((k) => `<option value="${k}" ${S.wkSort === k ? 'selected' : ''}>${t('wkS_' + k)}</option>`).join('');
    const tbl = `<section class="card"><h3>${t('wkWkT', sel.w)}<small>${t('wkWkS', sel.n)}${sel.live ? ' · ' + t('wkLiveTag') : ''}</small></h3>
      <div class="pad">${tiles}<p class="note wksrc">${src}${sel.live ? ' ' + t('wkLive') : ''}</p><p class="note wksrc wkmob">${t('wkMob')}</p></div>
      <div class="bar"><div class="chips">${['ALL', 'QB', 'RB', 'WR', 'TE'].map((p) => `<button type="button" data-wkp="${p}" aria-pressed="${S.wkPos === p}">${p === 'ALL' ? t('wkAll') : p}</button>`).join('')}</div>
        <label class="field"><span>${t('wkSort')}</span><select id="wkSort">${sorts}</select></label>
        <label class="field" style="flex:1 1 160px"><span>${t('search')}</span><input id="wkQ" type="search" value="${esc(S.wkQ || '')}" autocomplete="off"></label></div>
      <div class="tablebox"><table class="grid wkp"><thead><tr><th>${t('wkC_p')}</th><th class="n">${t('wkC_o')}</th><th class="n">${t('wkC_c')}</th><th class="n">${t('wkC_a')}</th><th class="n hide-s">${t('wkC_eo')}</th><th class="n hide-s">${t('wkC_ec')}</th><th>${t('wkC_who')}</th>${hasR ? `<th class="n hide-s">${t('wkC_r')}</th>` : ''}</tr></thead>
        <tbody>${body || `<tr class="static"><td colspan="${hasR ? 8 : 7}" class="dim">${t('wkNone')}</td></tr>`}</tbody></table></div>${more}</section>`;
    const method = `<section class="card"><h3>${t('wkMT')}</h3><div class="pad prose"><p>${t('wkM1')}</p><p>${t('wkM2')}</p><p>${t('wkM3')}</p><p>${t('wkM4')}</p></div></section>`;
    app.innerHTML = `${pageHero(t('wkT', sel.w), t('wkP') + stats)}<div class="stack">${season}${tbl}${posT}${method}</div>`;
  }


  /* ------------------------------------------------------------------ shell */
  function chrome() {
    document.documentElement.lang = S.lang === 'zh' ? 'zh-CN' : 'en';
    $('#brandWeek').textContent = `${H.meta.season} · ${t('week', H.meta.week)}`;
    $('#tabs').innerHTML = PAGES.map((p) => `<a href="#${p}" ${S.page === p ? 'aria-current="page"' : ''}>${t(p)}</a>`).join('');
    fitTabs();
    $('#fmtSeg').innerHTML = Object.entries(FMT).map(([k, l]) => `<button type="button" data-fmt="${k}" aria-pressed="${S.fmt === k}">${l}</button>`).join('');
    $('#langBtn').textContent = S.lang === 'zh' ? 'EN' : '中文';
    $('#foot').textContent = t('foot');
  }
  function tabFade() {                                                  /* a fade on the side where more tabs are hidden */
    const tb = $('#tabs');
    tb.classList.toggle('fl', tb.scrollLeft > 2);
    tb.classList.toggle('fr', tb.scrollLeft + tb.clientWidth < tb.scrollWidth - 2);
  }
  function fitTabs() {                                                   /* tabs that do not fit beside the brand get their own row */
    const top = $('.top'), tb = $('#tabs');
    top.classList.remove('tabrow');
    if (tb.scrollWidth > tb.clientWidth + 1) top.classList.add('tabrow');
    tabFade();
  }
  function showTab() {                                                  /* bring the current page's tab into view in a scrolling row */
    const tb = $('#tabs'), c = $('#tabs [aria-current]');
    if (c && tb.scrollWidth > tb.clientWidth + 1) tb.scrollLeft = Math.max(0, c.offsetLeft - (tb.clientWidth - c.offsetWidth) / 2);
    tabFade();
  }
  $('#tabs').addEventListener('scroll', tabFade, { passive: true });
  if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', () => { fitTabs(); showTab(); });
  window.addEventListener('resize', () => { clearTimeout(fitTabs.t); fitTabs.t = setTimeout(fitTabs, 80); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if ($('#tabs').children.length) fitTabs(); });   /* widths change once the web fonts load */
  function render(keepFocus) {
    const id = keepFocus && document.activeElement ? document.activeElement.id : null, pos = id && document.activeElement.selectionStart;
    const kept = $$('[data-keep]').map((e) => [e.dataset.keep, e.scrollLeft]), sy = window.scrollY;
    chrome();
    ({ board: renderBoard, calls: renderCalls, bold: renderBold, weekly: renderWeekly, matchups: renderMatchups, defenses: renderDefenses, lineup: renderLineup, model: renderModel }[S.page])();
    if (S.sel) renderSheet();
    kept.forEach(([k, v]) => { const e = $(`[data-keep="${k}"]`); if (e) e.scrollLeft = v; });
    if (window.scrollY !== sy) window.scrollTo(0, sy);
    if (id) { const el = document.getElementById(id); if (el) { el.focus({ preventScroll: true }); try { if (pos != null) el.setSelectionRange(pos, pos); } catch (e) { /* not a text field */ } } }
    fitTabs();                                                           /* the page body can change the width (a scrollbar appears) */
  }
  function route() {
    const h = location.hash.replace('#', ''), np = PAGES.includes(h) ? h : 'board';
    if (S.sel && np !== S.page) dropSheet();
    S.page = np;
    window.scrollTo(0, 0);
    render();
    showTab();
    app.classList.remove('enter'); void app.offsetWidth; app.classList.add('enter');
    clearTimeout(route.t); route.t = setTimeout(() => app.classList.remove('enter'), 900);
  }
  const dropSheet = () => { S.sel = null; S.opener = null; S.openerEl = null; renderSheet(); };
  const closeSheet = () => {
    const el0 = S.openerEl, pid = S.opener, idx = S.openerIdx;
    dropSheet();
    let o = el0 && document.contains(el0) ? el0 : null;
    if (!o && pid) o = $$(`#app [data-pid="${pid}"]`)[idx > 0 ? idx : 0] || null;   /* the page was redrawn: same element by position */
    if (o) { if (!o.matches('button, a[href], input, select, textarea, [tabindex]')) o.tabIndex = -1; o.focus({ preventScroll: true }); }
  };
  function toggleRoster(id) {
    const cur = rosterIds();
    S.roster = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    store.set('roster', S.roster);
  }
  async function liveWx(g) {
    const msg = $('#wxMsg');
    try {
      const day = g.kickoff.slice(0, 10), u = `https://api.open-meteo.com/v1/forecast?latitude=${g.lat}&longitude=${g.lon}&hourly=temperature_2m,wind_speed_10m,precipitation&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=UTC&start_date=${day}&end_date=${day}`;
      const r = await fetch(u); if (!r.ok) throw new Error(r.status);
      const j = await r.json(), hrs = j.hourly.time.map((x) => Date.parse(x + 'Z')), k0 = Date.parse(g.kickoff);
      let i = 0; hrs.forEach((x, n) => { if (Math.abs(x - k0) < Math.abs(hrs[i] - k0)) i = n; });
      const sl = (a) => a.slice(i, i + 4).filter((x) => x != null), avg = (a) => a.reduce((s, x) => s + x, 0) / Math.max(a.length, 1);
      const pr = sl(j.hourly.precipitation).reduce((s, x) => s + x, 0);
      S.wx[g.id] = { temp: Math.round(avg(sl(j.hourly.temperature_2m))), wind: Math.round(avg(sl(j.hourly.wind_speed_10m))), precip: pr >= 1 ? 1 : 0, live: true };
      render();
    } catch (e) { if (msg) msg.textContent = t('liveFail'); }
  }

  document.addEventListener('click', (ev) => {
    const hl = ev.target.closest('#sheet a[href^="#"]');
    if (hl) { dropSheet(); if (hl.getAttribute('href') === location.hash) window.scrollTo(0, 0); return; }   /* the link itself navigates */
    const el = ev.target.closest('[data-fmt],[data-pos],[data-game],[data-pid],[data-mode],[data-rm],[data-add],[data-acc],[data-cal],[data-lab],[data-tw],[data-cw],[data-wk],[data-wkp],[data-wkh],[data-dsort],[data-precip],[data-txs],[data-txr],[data-flp],[data-flm],#langBtn,#moreBtn,#sheetX,#scrim,#rosterBtn,#clearBtn,#wxReset,#wxLive,#wkMore');
    if (!el) { $$('.sugg ul').forEach((u) => { u.hidden = true; }); return; }
    const d = el.dataset;
    if (el.id === 'langBtn') { S.lang = S.lang === 'zh' ? 'en' : 'zh'; store.set('lang', S.lang); return render(); }
    if (d.fmt) { S.fmt = d.fmt; store.set('fmt', S.fmt); return render(); }
    if (d.rm) { ev.stopPropagation(); toggleRoster(d.rm); return render(); }
    if (d.add) {
      const box = el.closest('.sugg'), inp = box.querySelector('input');
      if (inp.classList.contains('h2hIn')) { const cur = S.h2h || $$('.h2hIn').map((x) => H.players.find((p) => p.name === x.value)?.id); cur[+inp.dataset.k] = d.add; S.h2h = cur; store.set('h2h', cur); }
      else if (!rosterIds().includes(d.add)) toggleRoster(d.add);
      return render();
    }
    if (d.pos) { S.pos = d.pos; S.limit = 60; return render(); }
    if (d.game) { if (S.page === 'matchups') S.mu = d.game; else { S.game = S.game === d.game ? null : d.game; S.limit = 60; } return render(); }
    if (d.mode) { S.mode = d.mode; return render(); }
    if (d.acc) { S.accSeason = +d.acc; return render(); }
    if (d.cal) { S.calPos = d.cal; return render(); }
    if (d.lab) { S.lab = d.lab; return render(); }
    if (d.tw) { S.trackWeek = +d.tw; S.trackQ = ''; return render(); }
    if (d.cw) { S.callWeek = +d.cw; return render(); }
    if (d.wk) { S.wk = +d.wk; S.wkLim = 40; render(); return wkFocus(el.classList.contains('wkbtn') ? `.wkbtn[data-wk="${d.wk}"]` : null); }
    if (d.wkh) { S.wkHit = +d.wkh; store.set('wkHit', S.wkHit); render(); return wkFocus(`[data-wkh="${d.wkh}"]`); }
    if (d.wkp) { S.wkPos = d.wkp; S.wkLim = 40; render(); return wkFocus(`[data-wkp="${d.wkp}"]`); }
    if (el.id === 'wkMore') { const n = document.querySelectorAll('table.wkp tbody tr').length; S.wkLim += 40; render(); return wkFocus('#wkMore', `table.wkp tbody tr:nth-child(${n + 1}) td.who`); }
    if (d.dsort) { S.defSort = { k: d.dsort, d: S.defSort.k === d.dsort ? -S.defSort.d : -1 }; return render(); }
    if (d.precip != null) { const g = GBY.get(S.mu); S.wx[g.id] = { ...curWx(g), precip: +d.precip, live: false }; return render(); }
    if (d.txs != null) { const c = { ...(S.tx[d.key] || {}) }; if (d.txs) c.script = d.txs; else delete c.script; if (Object.keys(c).length) S.tx[d.key] = c; else delete S.tx[d.key]; return render(true); }
    if (d.flp) { S.flPos = d.flp; return render(true); }
    if (d.flm) { S.flMode = d.flm; return render(true); }
    if (d.txr) { delete S.tx[d.txr]; return render(true); }
    if (el.id === 'moreBtn') { S.limit += 60; return render(); }
    if (el.id === 'sheetX' || el.id === 'scrim') return closeSheet();
    if (el.id === 'rosterBtn') { toggleRoster(S.sel); return render(); }
    if (el.id === 'clearBtn') { S.roster = []; store.set('roster', S.roster); return render(); }
    if (el.id === 'wxReset') { delete S.wx[S.mu]; return render(); }
    if (el.id === 'wxLive') return liveWx(GBY.get(S.mu));
    if (d.pid) { if (!el.closest('#sheet')) { S.opener = d.pid; S.openerEl = el; S.openerIdx = $$(`#app [data-pid="${d.pid}"]`).indexOf(el); } S.sel = d.pid; renderSheet(); $('#sheet').scrollTop = 0; $('#sheet').focus({ preventScroll: true }); }
  });
  document.addEventListener('input', (ev) => {
    const el = ev.target;
    if (el.id === 'q') { S.q = el.value; S.limit = 60; return render(true); }
    if (el.id === 'trackQ') { S.trackQ = el.value; return render(true); }
    if (el.id === 'wkQ') { S.wkQ = el.value; S.wkLim = 40; return render(true); }
    if (el.id === 'addIn' || el.classList.contains('h2hIn')) return suggest(el);
    if (el.classList.contains('txS')) { S.tx[el.dataset.key] = { ...(S.tx[el.dataset.key] || {}), [el.dataset.k]: +el.value / 100 }; el.closest('label').querySelector('output').textContent = el.value + '%'; return; }
    if (el.id === 'wxTemp' || el.id === 'wxWind') { const g = GBY.get(S.mu), w = { ...curWx(g), live: false }; w[el.id === 'wxTemp' ? 'temp' : 'wind'] = +el.value; S.wx[g.id] = w; el.closest('label').querySelector('output').textContent = el.value; }
  });
  document.addEventListener('change', (ev) => {
    const el = ev.target;
    if (el.id === 'sortSel') { S.sort = el.value; return render(); }
    if (el.id === 'wkSort') { S.wkSort = el.value; S.wkLim = 40; return render(); }
    if (el.dataset.slot) { S.slots[el.dataset.slot] = clamp(+el.value || 0, 0, 4); store.set('slots', S.slots); return render(true); }
    if (el.id === 'wxTemp' || el.id === 'wxWind' || el.classList.contains('txS')) return render(true);
  });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && S.sel) closeSheet(); });
  /* one tooltip for every [data-tip] */
  const tip = $('#tip');
  document.addEventListener('pointermove', (ev) => {
    const el = ev.target.closest && ev.target.closest('[data-tip]');
    if (!el || ev.pointerType === 'touch') { tip.classList.remove('on'); return; }
    tip.textContent = el.dataset.tip; tip.classList.add('on');
    const x = clamp(ev.clientX, 150, innerWidth - 150), y = ev.clientY < 90 ? ev.clientY + 54 : ev.clientY - 12;
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  });
  document.addEventListener('pointerleave', () => tip.classList.remove('on'));
  document.addEventListener('pointerdown', () => tip.classList.remove('on'));   /* a click that opens a sheet must not leave the old tip floating */
  window.addEventListener('hashchange', route);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => render());
  new MutationObserver(() => render()).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  route();
})();
