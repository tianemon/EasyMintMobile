type PetPersona = 'free' | 'lively' | 'gentle' | 'cool' | 'witty' | 'professional';

export const interactionHabits=["brief","own_mistakes","listen","playful","quiet"] as const;
export type InteractionHabit=typeof interactionHabits[number];
export type Avatar = Exclude<import('./types').MintBotStyle, 'catgirl-nap'>;
type Character = {
  mode: 'simple'|'detailed'; enabled: boolean; growing: boolean; baseOnly?: boolean;
  description?: string; simpleTraits?: string[]; rapport?: string; growthNotes?: string; traits: string[]; notes: Record<string,string>; growthText?: string;
};
export interface InteractionSettings {
  habits: InteractionHabit[];
  privateName: string;
  characters?: Partial<Record<Avatar,Character>>;
}
export interface InteractionSnapshot {
  bases: Record<Avatar,string>;
  unavailable: Avatar[];
  revision:string;
  settings:InteractionSettings;
  canUndo:boolean;
}
export type InteractionEdit={revision:string}&({action:"save";settings:InteractionSettings}|{action:"undo"});

export function editCharacter(settings:InteractionSettings, avatar:Avatar, change:{growing:boolean}|{description:string}) {
  const old = settings.characters?.[avatar];
  const current:Character=old??{mode:'simple',enabled:false,growing:false,traits:[],notes:{}};
  const next:Character='description' in change
    ? {...current,enabled:true,baseOnly:false,mode:'simple',description:change.description}
    : {...current,enabled:true,baseOnly:!current.enabled||current.baseOnly,growing:change.growing};
  return {...settings,characters:{...settings.characters,[avatar]:next}};
}

export function maintenancePatch(enabled?:boolean) {
  return enabled===undefined ? {} : {capabilities:{'memory-maintenance':enabled}};
}
export function maintenanceState(response:Pick<import('./types').MiBoStatus,'capabilities'>, expected?:boolean) {
  const setting=response.capabilities?.find(c=>c.id==='memory-maintenance');
  const memory=response.capabilities?.find(c=>c.id==='memory');
  if(!setting||!memory||typeof setting.configured!=='boolean'||(expected!==undefined&&expected!==setting.configured))
    throw new Error('主机未确认后台个性化设置');
  return {configured:setting.configured,memoryEnabled:memory.enabled};
}

export const tones: Record<PetPersona, [string, string]> = {
  free: ['自由', '今天想让我怎么配合你？直接说就好'],
  lively: ['活泼', '轮到我给你取名字啦！你喜欢我怎么叫你？ 👋'],
  gentle: ['温柔', '按你舒服的方式来。想让我怎么称呼你，随时告诉我'],
  cool: ['高冷', '称呼？我可以破例听一次你的意见'],
  witty: ['吐槽', '先说好，别给我起名叫「新建文件夹」'],
  professional: ['专业', '先给结论，还是边做边讲？你来定'],
};
export const toneNames = Object.keys(tones) as PetPersona[];
export const habitLabels: Record<InteractionHabit, string> = {
  brief: '谈工作，先给结论',
  own_mistakes: '错了先认错，再修正',
  listen: '聊想法时先听我说完',
  playful: '闲聊可以接梗、发表情',
  quiet: '专注时少打扰、少追问',
};
export function interactionPreview(settings: InteractionSettings, reveal: boolean): string {
  if (reveal && settings.privateName.trim()) return settings.privateName.trim()+'，我在听';
  return tones.free[1];
}
export function toggleHabit(settings: InteractionSettings, habit: InteractionHabit): InteractionSettings {
  const habits = settings.habits.includes(habit) ? settings.habits.filter(h => h !== habit) : [...settings.habits, habit];
  return { ...settings, habits };
}
