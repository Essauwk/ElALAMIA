import {isCoordinate} from './geo.ts'

const decimal='[+-]?(?:[0-9]+(?:\\.[0-9]*)?|\\.[0-9]+)'
const pair=new RegExp('^\\s*('+decimal+')\\s*[,،]\\s*('+decimal+')\\s*$')

export function parseCoordinatePair(input:string){
 const normalized=input.replace(/[٠-٩۰-۹]/g,digit=>String(digit.charCodeAt(0)&15)).replace(/٫/g,'.').replace(/−/g,'-')
 const match=pair.exec(normalized)
 if(!match)return undefined
 const point={lat:Number(match[1]),lng:Number(match[2])}
 return isCoordinate(point)?point:undefined
}
