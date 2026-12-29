import {z} from 'zod';
import {bindMobilePet,mobilePetSchema} from './mobile-pet';
import type {LivePet} from './live-pet';

/** Native, foreground-only receiver. No chat send, device lookup or model call. */
export function bindPetForCall(instanceId:string):LivePet|undefined {
  const perform=bindMobilePet(instanceId);
  if(!perform)return;
  const schema=z.toJSONSchema(mobilePetSchema,{target:'draft-7'});
  return {
    description:'当前手机前台 MiBo的短动作，可同时叠加不同部位。glance 必填 target；仅 wave/offer_hand/blink 可指定 side。最多 16 步 30 秒，气泡可省略，不带隐私内容。',
    parameters:{type:'object',properties:schema.properties,required:['steps'],additionalProperties:false},
    async perform(raw,current){
      const parsed=mobilePetSchema.safeParse(raw);
      return parsed.success&&current()&&await perform(parsed.data);
    },
  };
}
