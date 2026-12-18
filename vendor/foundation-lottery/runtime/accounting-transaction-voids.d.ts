export function wasVoided(
  corrections: ReadonlyArray<{entityType:string; entityId:string; version:number; replacement?:{voided?:boolean}}>,
  type: string,
  id: string,
): boolean
