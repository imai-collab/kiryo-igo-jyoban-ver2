import type {
  BoardState,
  CoachApiResponse,
  CoachFeedback,
  GamePhase,
  JosekiLesson,
  Point,
} from '../types/go.ts';
import {
  BOARD_SIZE,
  describeShapeRelation,
  getBoardRegion,
  getCornerOccupancy,
  getEdgeLine,
  pointToCoord,
} from './goEngine.ts';

/** Determines current game phase from move count and joseki completion */
export function detectGamePhase(
  state: BoardState,
  activeLesson?: JosekiLesson | null,
): GamePhase {
  if (activeLesson) {
    const step = activeLesson.steps[state.moveCount - 1];
    if (step) return step.phase;
    if (state.moveCount >= activeLesson.steps.length) return '中盤への展開';
  }
  if (state.moveCount <= 6) return '布石';
  if (state.moveCount <= 16) return '定石';
  return '中盤への展開';
}

/** Suggests unplayed big corner/side points (大場) using board occupancy */
export function suggestBigPoints(state: BoardState): string[] {
  const corners = getCornerOccupancy(state.grid);
  const candidates: string[] = [];

  if (corners.topRight === 0) candidates.push('Q16');
  if (corners.topLeft === 0) candidates.push('D16');
  if (corners.bottomRight === 0) candidates.push('Q4');
  if (corners.bottomLeft === 0) candidates.push('D4');

  if (candidates.length === 0) {
    // All four corners occupied -> suggest open side star points
    const sidePoints: Array<{ coord: string; x: number; y: number }> = [
      { coord: 'Q10', x: 15, y: 9 },
      { coord: 'D10', x: 3, y: 9 },
      { coord: 'K16', x: 9, y: 3 },
      { coord: 'K4', x: 9, y: 15 },
    ];
    for (const sp of sidePoints) {
      if (state.grid[sp.y][sp.x] === null) {
        let nearby = 0;
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const nx = sp.x + dx;
            const ny = sp.y + dy;
            if (nx >= 0 && nx < BOARD_SIZE && ny >= 0 && ny < BOARD_SIZE && state.grid[ny][nx] !== null) {
              nearby++;
            }
          }
        }
        if (nearby === 0) candidates.push(sp.coord);
      }
    }
  }

  return candidates.slice(0, 3);
}

/** Generates immediate rule-based coach feedback for the latest user move */
export function evaluateMoveFeedback(
  state: BoardState,
  lastPoint: Point | null,
  activeLesson?: JosekiLesson | null,
): CoachFeedback {
  const phase = detectGamePhase(state, activeLesson);
  const bigPoints = suggestBigPoints(state);

  if (!lastPoint) {
    return {
      phase,
      headline:
        state.moveCount === 0
          ? 'まずは四隅（星や小目）から打ち始めましょう。'
          : 'パスが選ばれました。盤上の広い場所を確認してみましょう。',
      priorityCheck: '基本の順番は「隅 → 辺 → 中央」です。',
      shapeCheck: '石同士の間隔は「一間トビ」「小ゲイマ」を目安にすると形が整います。',
      nextStepHint:
        bigPoints.length > 0
          ? `次のおすすめ大場候補：${bigPoints.join('・')}`
          : '定石が一段落した隅から離れた、広い辺や中央の模様へ目を向けましょう。',
    };
  }

  const lastColor = state.history[state.history.length - 1]?.color ?? 'B';
  const coord = pointToCoord(lastPoint);
  const region = getBoardRegion(lastPoint);
  const line = getEdgeLine(lastPoint);
  const shapeInfo = describeShapeRelation(state.grid, lastPoint, lastColor);
  const corners = getCornerOccupancy(state.grid);
  const emptyCorners = [
    corners.topRight === 0 ? 'Q16' : null,
    corners.topLeft === 0 ? 'D16' : null,
    corners.bottomRight === 0 ? 'Q4' : null,
    corners.bottomLeft === 0 ? 'D4' : null,
  ].filter((c): c is string => c !== null);

  let priorityCheck = '';
  if (region === '中央' && state.moveCount <= 10 && emptyCorners.length > 0) {
    priorityCheck = `まだ空き隅（${emptyCorners.join('・')}）が残っています。序盤は中央より先に隅へ打つ方が効率的です。`;
  } else if (region === '隅' && line <= 2 && state.moveCount <= 10) {
    priorityCheck = `${coord}は${line}線（かなり低い位置）です。序盤は3線・4線から構えると広がりやすくなります。`;
  } else if (region === '隅') {
    priorityCheck = `隅の${line}線への着手です。${line === 4 ? '中央への進出にも強い星の高さ' : line === 3 ? '地をまとめやすい小目・三々の高さ' : 'しっかりした位置'}で、優先度に合っています。`;
  } else if (region === '辺') {
    priorityCheck = `辺への展開（${line}線）です。${emptyCorners.length > 0 ? `なお空き隅（${emptyCorners[0]}など）がまだ空いています。` : '四隅が埋まっているため、良いタイミングの大場です。'}`;
  } else {
    priorityCheck = '中央方面への着手です。辺の陣地バランスを見ながら石のつながりを意識しましょう。';
  }

  const shapeCheck =
    shapeInfo.distance === null
      ? '最初の方面の石です。ここから周囲へ「シマリ」や「開き」で広げていけます。'
      : `近くの味方の石との関係は「${shapeInfo.shape}」です。`;

  const nextStepHint =
    bigPoints.length > 0
      ? `定石や応手が一段落したら、大場候補（${bigPoints.join('・')}）への展開を検討してみてください。`
      : '周囲の石と切り離されないよう、一間トビやコスミで連絡を保ちながら模様を広げましょう。';

  const headline =
    region === '中央' && emptyCorners.length > 0 && state.moveCount <= 10
      ? `${coord}（中央）は少し早いかもしれません。隅を優先すると得をします。`
      : `${coord}（${region}・${line}線）：${shapeInfo.shape.split('（')[0]}`;

  return {
    phase,
    headline,
    priorityCheck,
    shapeCheck,
    nextStepHint,
    moveCoord: coord,
  };
}

/** Rule-based fallback response matching CoachApiResponse shape */
export function buildFallbackCoachAdvice(
  state: BoardState,
  activeLesson: JosekiLesson | null,
  fallbackReason?: 'missing_key' | 'upstream_error',
): CoachApiResponse {
  const phase = detectGamePhase(state, activeLesson);
  const nextStep = activeLesson ? activeLesson.steps[state.moveCount] : undefined;
  const bigPoints = suggestBigPoints(state);
  const lastMove = state.history[state.history.length - 1];
  const lastFeedback = evaluateMoveFeedback(state, lastMove?.point ?? null, activeLesson);

  if (nextStep) {
    return {
      source: 'fallback',
      fallbackReason,
      phase: nextStep.phase,
      headline: `次は「${nextStep.shapeName}」の考え方です`,
      reasoning: nextStep.purpose,
      priorityAdvice: lastFeedback.priorityCheck,
      shapeAdvice: `${nextStep.merit} 一方で、${nextStep.demerit}`,
      bigPointAdvice: nextStep.bigPointHint ?? (bigPoints.length > 0 ? `他の大場候補：${bigPoints.join('・')}` : '局所が落ち着いたら広い方面へ展開しましょう。'),
      suggestedCoords: [nextStep.coord, ...bigPoints.filter((c) => c !== nextStep.coord)].slice(0, 2),
    };
  }

  const nextColorLabel = state.turn === 'B' ? '黒番' : '白番';
  return {
    source: 'fallback',
    fallbackReason,
    phase,
    headline: `${nextColorLabel}：${bigPoints.length > 0 ? '空き隅・辺の大場を優先' : '石のつながりと模様の拡大'}`,
    reasoning:
      bigPoints.length > 0
        ? `盤面にはまだ価値の高い大場（${bigPoints.join('・')}）が空いています。狭い戦いに急がず、広い場所から陣地の骨組みを作るのが基本です。`
        : '四隅と主な辺がある程度埋まっています。弱い自分の石を「一間トビ」や「コスミ」で軽く補強しながら、相手の模様の境目を意識して打ちましょう。',
    priorityAdvice: lastFeedback.priorityCheck,
    shapeAdvice: lastFeedback.shapeCheck,
    bigPointAdvice:
      bigPoints.length > 0
        ? `おすすめ候補：${bigPoints.join('・')}（隅 → 辺 → 中央の優先度）`
        : '相手の石と密着するツケよりも、少し離れた「開き」や「トビ」を選ぶと形が崩れにくくなります。',
    suggestedCoords: bigPoints,
  };
}
