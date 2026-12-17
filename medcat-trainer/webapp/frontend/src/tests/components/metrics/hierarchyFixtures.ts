// FINDING has no name, like SNOMED ancestors outside a subset CDB.
export const hierarchy = {
  FINDING: { name: null, parents: [] },
  ROOT: { name: 'Clinical finding', parents: ['FINDING'] },
  ENDO: { name: 'Endocrine disorder', parents: ['ROOT'] },
  DM: { name: 'Diabetes mellitus', parents: ['ENDO'] },
  DMT1: { name: 'Diabetes mellitus type 1', parents: ['DM'] },
  DMT2: { name: 'Diabetes mellitus type 2', parents: ['DM'] },
  ASTHMA: { name: 'Asthma', parents: ['ROOT'] }
}

export const example = (cui: string, start: number, projectId = 1, documentId = 1) => ({
  cui, start, end: start + 5, project_id: projectId, document_id: documentId, source_value: 'x'
})

// DMT2 annotated at 0 but the model predicted DM there; DM annotated at 50 but the model
// predicted DMT1 (never annotated, so it has no summary row).
export const items = () => [
  {
    cui: 'DM', concept_name: 'Diabetes mellitus', concept_count: 3, value: ['diabetes'], variations: 1,
    tps: 2, fps: 1, fns: 1, cui_prec: 2 / 3, cui_rec: 2 / 3, cui_f1: 2 / 3,
    tp_examples: [example('DM', 10), example('DM', 20)], fp_examples: [example('DM', 0)], fn_examples: [example('DM', 50)]
  },
  {
    cui: 'DMT2', concept_name: 'Diabetes mellitus type 2', concept_count: 2, value: ['t2dm', 'diabetes'], variations: 2,
    tps: 1, fps: 0, fns: 1, cui_prec: 1, cui_rec: 0.5, cui_f1: 2 / 3,
    tp_examples: [example('DMT2', 30)], fp_examples: [], fn_examples: [example('DMT2', 0)]
  },
  {
    cui: 'ASTHMA', concept_name: 'Asthma', concept_count: 3, value: ['asthma'], variations: 1,
    tps: 3, fps: 1, fns: 0, cui_prec: 0.75, cui_rec: 1, cui_f1: 6 / 7,
    tp_examples: [example('ASTHMA', 100), example('ASTHMA', 110), example('ASTHMA', 120)],
    fp_examples: [example('ASTHMA', 200)], fn_examples: []
  }
]

export const fpOnlyItems = () => [
  { cui: 'DMT1', concept_name: 'Diabetes mellitus type 1', fps: 1, fp_examples: [example('DMT1', 50)] }
]
