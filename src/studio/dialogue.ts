// Dialogue scenes: who says what. The spoken lines become the scene's "say", so timing and subtitles work as usual.
export const expressions = ['neutral', 'happy', 'sad', 'surprised', 'worried'] as const;
export const poses = ['rest', 'wave', 'point', 'think', 'cheer'] as const;
export type Expression = (typeof expressions)[number];
export type Pose = (typeof poses)[number];
export type Line = {who: string; say: string; expression?: Expression; pose?: Pose; react?: Record<string, Expression>; sprout?: number};
export type Character = {name: string; body: 'kid' | 'robot'; voice: string; speed?: number; colors: {main: string; accent: string; skin: string; hair: string}};
export type Cast = Record<string, Character>;

export const dialogueProblems = (spec: any, cast: Cast): string[] => {
  const problems: string[] = [];
  const need = (ok: unknown, message: string) => ok || problems.push(message);
  for (const [id, c] of Object.entries(cast)) need(c?.name && ['kid', 'robot'].includes(c.body) && c.voice && c.colors?.main && c.colors.accent && c.colors.skin && c.colors.hair, `character "${id}" needs name, body (kid/robot), voice and colors`);
  for (const scene of spec.scenes ?? []) {
    if (scene.template !== 'dialogue') continue;
    need(scene.dialogue?.length, `scene "${scene.id}": a dialogue scene needs "dialogue" lines`);
    const order: string[] = scene.props?.order ?? Object.keys(cast);
    need(order.length >= 1 && order.length <= 3 && order.every((id) => cast[id]), `scene "${scene.id}": "order" lists 1 to 3 cast members`);
    for (const line of scene.dialogue ?? []) {
      const where = `scene "${scene.id}"`;
      need(order.includes(line.who), `${where}: "${line.who}" is not on stage`);
      need(line.say?.trim(), `${where}: a line has no words`);
      need(!line.expression || expressions.includes(line.expression), `${where}: unknown expression "${line.expression}"`);
      need(!line.pose || poses.includes(line.pose), `${where}: unknown pose "${line.pose}"`);
      for (const [id, e] of Object.entries(line.react ?? {})) need(order.includes(id) && expressions.includes(e as Expression), `${where}: bad reaction "${id}: ${e}"`);
    }
  }
  return problems;
};

export const withSpokenLines = <T extends {scenes: any[]}>(spec: T): T => ({...spec, scenes: spec.scenes.map((s) => (s.dialogue ? {...s, say: s.dialogue.map((l: Line) => l.say)} : s))});

/** How everyone looks while line `n` is current: expressions persist until changed; a pose lasts one line. */
export const stateAt = (lines: Line[], order: string[], n: number) => {
  const state = Object.fromEntries(order.map((id) => [id, {expression: 'neutral' as Expression, pose: 'rest' as Pose}]));
  let sprout: number | undefined;
  for (let i = 0; i <= n && i < lines.length; i++) {
    const line = lines[i];
    for (const id of order) state[id].pose = 'rest';
    if (line.expression) state[line.who].expression = line.expression;
    if (line.pose) state[line.who].pose = line.pose;
    for (const [id, e] of Object.entries(line.react ?? {})) state[id].expression = e;
    if (line.sprout !== undefined) sprout = line.sprout;
  }
  return {state, sprout};
};
