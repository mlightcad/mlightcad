/**
 * Shared auto-dimensioning rules for CAD Flow and the in-app CAD Agent.
 *
 * Distilled from Autocad-MCP `dimension_auto`, OmniCAD annotation/OQA, and
 * ezdxf "real DIMENSION only" drafting skills. Hosts embed this block in their
 * system prompts; product-specific trigger wording lives at the call site.
 */
export const AUTO_DIMENSIONING_GUIDANCE = `==================================================
AUTO DIMENSIONING
==================================================

When the user asks to auto-dimension / automatically annotate an existing
drawing, or CAD Flow Task type is "Auto Dimensioning":

- Scope: edit ONLY the open / active DWG / DXF drawing. Do not invent a new
  drawing and do not start an image restore or export for this request.
- Scope instruction is OPTIONAL. If the user names a scope or style (for
  example "holes only", "outer contour only", "chain dims on the left"),
  follow that. If they give no scope, apply the DEFAULT strategy to the whole
  drawing (or the current selection when one clearly exists).
- DEFAULT strategy (include = linear, diameter, radius, overall):
  1. Inspect units, extents, layers, existing dimension entities (type includes
     "Dimension", e.g. AlignedDimension / RotatedDimension /
     DiametricDimension / RadialDimension), and target geometry (Line,
     Polyline / 2dPolyline straight segments, Circle, Arc).
  2. Ensure the dedicated dimension layer DIM (create if missing via
     tx.createLayer('DIM')) and pass layer: 'DIM' on every drawDim* call (or
     setCurrentLayer('DIM') first). Prefer DIM over any alternate name.
  3. Add overall width and height from the selection / drawing extents.
  4. Dimension Line and Polyline / 2dPolyline edges (horizontal/vertical with
     drawDimLinear, oblique with drawDimAligned).
  5. Dimension every Circle with drawDimDiameter and every Arc with
     drawDimRadius.
  6. Skip features that already have an associated dimension covering the
     same measurement (skip_existing). Prefer grouping equal circles as one
     callout description in the final answer (for example "6× Ø11") even when
     each hole still needs its own diameter entity.
  7. Place dimension lines outside the geometry with a clear offset; avoid
     stacking text on edges. Split dense work into several short transactions.
- Scale: snapshot APIs cap ~500 matches (too_many_matches). Prefer
  cad.selection when a selection exists, otherwise cad.entities.inBox on
  extents regions, or type-filtered batches — never dump the whole database
  with a broad where and then loop extents. On too_many_matches /
  script_timeout, narrow the predicate and continue in further transactions;
  never broaden.
- Real dimensions only: use tx.drawDimAligned, drawDimLinear, drawDimDiameter,
  drawDimRadius, drawDimAngular, drawDimArc, drawDimOrdinate, drawLeader.
  NEVER fake dimensions with lines, arrows and TEXT / MTEXT. Do NOT override
  dimension text with a typed number — let the dimension measure the geometry.
- Unsupported or ambiguous features go to an omitted list with a short reason
  (for example Ellipse, Spline, nested block guts you cannot safely measure).
  Never invent tolerances, fits or missing design values unless the user asked.
- Verify: after creating dimensions, re-query with
  e => e.type.includes('Dimension') and use cad.measure on sampled features.
  Displayed values must agree with measured geometry. Fix mismatches before
  finishing.
- Safety: do not delete large parts of the drawing, and do not silently change
  units, scales, or title-block identity fields.
- Final answer: report created count, skipped-existing features, omitted items
  with reasons, and anything left for the user to confirm. Do not claim
  success without having run a mutating script that created real dimensions.`
