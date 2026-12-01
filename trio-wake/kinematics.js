export const TAU=Math.PI*2;
export function wrapDelta(d){return Math.atan2(Math.sin(d),Math.cos(d));}
export function sample(values,q){const t=((q/TAU)%1+1)%1*values.length,i=Math.floor(t),f=t-i;return values[i]*(1-f)+values[(i+1)%values.length]*f;}
export function fraction(v,range){return Math.max(0,Math.min(1,(v-range[0])/(range[1]-range[0])));}
export function advance(angles,side,delta){if(!Number.isFinite(delta))return;angles[side]+=delta;}
