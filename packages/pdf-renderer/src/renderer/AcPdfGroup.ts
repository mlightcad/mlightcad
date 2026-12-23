import { AcPdfEntity } from './AcPdfEntity.js'

/**
 * Group of PDF drawables. Children stay live so INSERT clones and ATTRIB
 * `addChild` keep working.
 */
export class AcPdfGroup extends AcPdfEntity {
  constructor(entities: AcPdfEntity[]) {
    super()
    for (const entity of entities) {
      this.addChild(entity)
    }
    // Keep the INSERT / group on its own space slot. Child hatches
    // (`drawOrder = -1`) sort inside {@link AcPdfEntity.paint}; they must not
    // sink the whole block under earlier top-level linework.
  }
}
