"""Unit tests for api.metrics.ProjectMetrics.

These tests exercise the pure-Python data-shaping logic in ProjectMetrics
using a synthetic MedCAT export. Code paths requiring an actual CAT model
are exercised by passing cat=None.
"""

from unittest.mock import MagicMock, patch

import pandas as pd
from django.test import TestCase

from ..metrics import ProjectMetrics


def _build_export(num_projects=1, num_docs=2, num_anns=2):
    """Build a synthetic MedCAT trainer export structure used for metrics tests."""
    projects = []
    next_id = 1
    for p_idx in range(num_projects):
        proj = {
            'id': p_idx + 1,
            'name': f'proj-{p_idx + 1}',
            'meta_anno_defs': [
                {'name': 'Presence', 'values': ['True', 'False']},
            ],
            'documents': [],
        }
        for d_idx in range(num_docs):
            doc = {
                'id': next_id,
                'name': f'doc-{next_id}',
                'text': 'some clinical text',
                'annotations': [],
            }
            next_id += 1
            for a_idx in range(num_anns):
                doc['annotations'].append({
                    'id': 1000 + a_idx + d_idx * 10 + p_idx * 100,
                    'cui': 'C001' if a_idx % 2 == 0 else 'C002',
                    'value': 'token',
                    'start': a_idx * 10,
                    'end': a_idx * 10 + 5,
                    'validated': True,
                    'correct': True,
                    'deleted': False,
                    'alternative': False,
                    'killed': False,
                    'irrelevant': False,
                    'manually_created': False,
                    'acc': 1.0,
                    'user': f'user{a_idx % 2}',
                    'last_modified': '2024-01-01 10:00:00.000000',
                    'meta_anns': {
                        'Presence': {
                            'name': 'Presence',
                            'value': 'True' if a_idx % 2 == 0 else 'False',
                            'acc': 1.0,
                            'validated': True,
                        }
                    },
                })
            proj['documents'].append(doc)
        projects.append(proj)
    return {'projects': projects}


class ProjectMetricsInitTests(TestCase):
    def test_annotations_extracted_with_project_and_doc_metadata(self):
        export = _build_export(num_projects=1, num_docs=1, num_anns=2)
        pm = ProjectMetrics(export, cat=None)
        self.assertEqual(len(pm.annotations), 2)
        ann = pm.annotations[0]
        self.assertEqual(ann['project'], 'proj-1')
        self.assertEqual(ann['project_id'], 1)
        self.assertEqual(ann['document_name'], 'doc-1')
        self.assertEqual(ann['document_id'], 1)
        self.assertIn('Presence', ann)  # meta annotations flattened

    def test_projects2names_and_doc_maps_populated(self):
        export = _build_export(num_projects=2, num_docs=2, num_anns=1)
        pm = ProjectMetrics(export, cat=None)
        self.assertEqual(pm.projects2names[1], 'proj-1')
        self.assertEqual(pm.projects2names[2], 'proj-2')
        self.assertEqual(len(pm.projects2doc_ids[1]), 2)
        self.assertEqual(len(pm.projects2doc_ids[2]), 2)
        # docs2names contains all docs
        self.assertEqual(len(pm.docs2names), 4)

    def test_meta_annotation_values_flattened_per_annotation(self):
        export = _build_export(num_projects=1, num_docs=1, num_anns=2)
        pm = ProjectMetrics(export, cat=None)
        # Two annotations: one True, one False
        presence_values = sorted(a['Presence'] for a in pm.annotations)
        self.assertEqual(presence_values, ['False', 'True'])


class AnnotationDataFrameTests(TestCase):
    def test_annotation_df_without_cat_does_not_add_concept_name(self):
        export = _build_export(num_anns=2)
        pm = ProjectMetrics(export, cat=None)
        df = pm.annotation_df()
        self.assertIsInstance(df, pd.DataFrame)
        self.assertEqual(len(df), 2 * 2)  # docs * anns
        self.assertNotIn('concept_name', df.columns)

    def test_concept_summary_without_cat_returns_basic_records(self):
        export = _build_export(num_anns=2)
        pm = ProjectMetrics(export, cat=None)
        summary = pm.concept_summary()
        self.assertIsInstance(summary, list)
        # All annotations are validated+correct, so all should appear
        cuis = {row['cui'] for row in summary}
        self.assertEqual(cuis, {'C001', 'C002'})

    def test_user_stats_groups_by_user(self):
        export = _build_export(num_docs=2, num_anns=2)
        pm = ProjectMetrics(export, cat=None)
        stats = pm.user_stats(by_user=True)
        self.assertIsInstance(stats, pd.DataFrame)
        users = set(stats['user'].tolist())
        self.assertEqual(users, {'user0', 'user1'})

    def test_user_stats_by_date_includes_date_column(self):
        export = _build_export(num_docs=1, num_anns=2)
        pm = ProjectMetrics(export, cat=None)
        stats = pm.user_stats(by_user=False)
        self.assertIn('date', stats.columns)
        self.assertIn('user', stats.columns)
        self.assertIn('count', stats.columns)


class RenameMetaAnnsTests(TestCase):
    def test_rename_meta_task_name(self):
        export = _build_export(num_docs=1, num_anns=1)
        pm = ProjectMetrics(export, cat=None)
        # The annotation initially has 'Presence' key.
        self.assertIn('Presence', pm.annotations[0])

        pm.rename_meta_anns(meta_anns2rename={'Presence': 'Existence'})

        # Original 'Presence' should be renamed to 'Existence'
        # Note: the rename happens on the underlying mct_export then _annotations()
        # is rebuilt. So check on the rebuilt annotations list.
        self.assertNotIn('Presence', pm.annotations[0])
        self.assertIn('Existence', pm.annotations[0])

    def test_rename_meta_value_when_specified(self):
        export = _build_export(num_docs=1, num_anns=1)
        pm = ProjectMetrics(export, cat=None)
        # Rename 'True' to 'Yes' inside the renamed task 'Existence'
        pm.rename_meta_anns(
            meta_anns2rename={'Presence': 'Existence'},
            meta_ann_values2rename={'Existence': {'True': 'Yes'}},
        )
        self.assertEqual(pm.annotations[0]['Existence'], 'Yes')


class EnrichMedcatMetricsTests(TestCase):
    def _examples(self):
        return {
            'tp': {},
            'fp': {
                'C001': [{
                    'project_id': 4,
                    'document_id': 9,
                    'project_name': 'Ward round',
                    'document_name': 'Note 9',
                    'source_value': 'asthma',
                    'text': 'history of asthma today',
                    'start': 11,
                    'end': 17,
                    'cui': 'C001',
                    'acc': 0.5,
                }]
            },
            'fn': {
                'C002': [{
                    'project id': 4,
                    'document id': 9,
                    'source value': 'diabetes',
                    'text': 'diabetes mellitus',
                    'start': 0,
                    'end': 8,
                    'cui': 'C002',
                    'acc': 1,
                }]
            },
        }

    @patch('api.metrics.AnnotatedEntity.objects.get')
    def test_snake_case_examples_are_normalized_and_assigned_a_user(self, mock_get):
        ann = MagicMock()
        ann.user.username = 'alice'
        mock_get.return_value = ann
        pm = ProjectMetrics(_build_export(), cat=None)

        examples = pm.enrich_medcat_metrics(self._examples())
        fp = examples['fp']['C001'][0]

        self.assertEqual(fp['user'], 'alice')
        self.assertEqual(fp['project id'], 4)
        self.assertEqual(fp['document id'], 9)
        self.assertEqual(fp['document name'], 'Note 9')
        self.assertEqual(fp['source value'], 'asthma')
        mock_get.assert_any_call(project_id=4, document_id=9, start_ind=11, end_ind=17)

    @patch('api.metrics.AnnotatedEntity.objects.get')
    def test_legacy_spaced_keys_still_resolve_the_annotation(self, mock_get):
        ann = MagicMock()
        ann.user.username = 'bob'
        mock_get.return_value = ann
        pm = ProjectMetrics(_build_export(), cat=None)

        examples = pm.enrich_medcat_metrics(self._examples())
        fn = examples['fn']['C002'][0]

        self.assertEqual(fn['user'], 'bob')
        self.assertEqual(fn['project_id'], 4)
        self.assertEqual(fn['document_id'], 9)
        self.assertEqual(fn['source_value'], 'diabetes')
        mock_get.assert_any_call(project_id=4, document_id=9, start_ind=0, end_ind=8)

    @patch('api.metrics.AnnotatedEntity.objects.get', side_effect=LookupError('missing'))
    def test_missing_annotation_still_normalizes_keys(self, _mock_get):
        pm = ProjectMetrics(_build_export(), cat=None)
        examples = pm.enrich_medcat_metrics(self._examples())
        fp = examples['fp']['C001'][0]
        self.assertIsNone(fp['user'])
        self.assertEqual(fp['source value'], 'asthma')


def _hierarchy_cat(pt2ch):
    cat = MagicMock()
    cat.cdb.addl_info = {'pt2ch': pt2ch} if pt2ch is not None else {}
    cat.cdb.get_name.side_effect = lambda cui: f'name-{cui}'
    return cat


class ConceptHierarchyTests(TestCase):
    def test_collects_every_ancestor_of_the_report_concepts(self):
        cat = _hierarchy_cat({'ROOT': ['ENDO', 'ASTHMA'], 'ENDO': ['DM'], 'DM': ['DMT1', 'DMT2']})
        pm = ProjectMetrics(_build_export(), cat=cat)

        hierarchy = pm.concept_hierarchy(['DMT2', 'ASTHMA'])

        self.assertEqual(set(hierarchy), {'DMT2', 'DM', 'ENDO', 'ROOT', 'ASTHMA'})
        self.assertEqual(hierarchy['DMT2'], {'name': 'name-DMT2', 'parents': ['DM']})
        self.assertEqual(hierarchy['ROOT']['parents'], [])
        self.assertNotIn('DMT1', hierarchy)

    def test_handles_multiple_parents_and_cycles(self):
        cat = _hierarchy_cat({'A': ['C'], 'B': ['C'], 'C': ['A']})
        pm = ProjectMetrics(_build_export(), cat=cat)

        hierarchy = pm.concept_hierarchy(['C'])

        self.assertEqual(set(hierarchy), {'A', 'B', 'C'})
        self.assertEqual(sorted(hierarchy['C']['parents']), ['A', 'B'])

    def test_ancestors_without_a_name_in_the_cdb_have_no_name(self):
        cat = _hierarchy_cat({'ROOT': ['DM']})
        cat.cdb.get_name.side_effect = lambda cui: 'Diabetes' if cui == 'DM' else cui
        pm = ProjectMetrics(_build_export(), cat=cat)

        hierarchy = pm.concept_hierarchy(['DM'])

        self.assertEqual(hierarchy['DM']['name'], 'Diabetes')
        self.assertIsNone(hierarchy['ROOT']['name'])

    def test_empty_without_a_cdb_hierarchy(self):
        self.assertEqual(ProjectMetrics(_build_export(), cat=_hierarchy_cat(None)).concept_hierarchy(['C001']), {})
        self.assertEqual(ProjectMetrics(_build_export(), cat=None).concept_hierarchy(['C001']), {})


class FpOnlyConceptTests(TestCase):
    @patch('api.metrics.AnnotatedEntity.objects.get', side_effect=LookupError('missing'))
    @patch('api.metrics.get_stats')
    def test_keeps_false_positives_of_concepts_without_correct_annotations(self, mock_get_stats, _mock_get):
        fp_example = {'cui': 'C003', 'project_id': 1, 'document_id': 1, 'start': 0, 'end': 5}
        mock_get_stats.return_value = (
            {'C001': 0, 'C003': 2}, {'C001': 0, 'C002': 0}, {'C001': 2, 'C002': 2},
            {}, {}, {}, {}, {'tp': {}, 'fn': {}, 'fp': {'C003': [fp_example, dict(fp_example)]}},
        )
        cat = _hierarchy_cat({})
        pm = ProjectMetrics(_build_export(), cat=cat)
        pm.annotation_df = lambda: ProjectMetrics(_build_export(), cat=None).annotation_df().assign(
            concept_name=lambda df: df['cui'])

        summary = pm.concept_summary()

        self.assertEqual({row['cui'] for row in summary}, {'C001', 'C002'})
        self.assertEqual(len(pm.fp_only_concepts), 1)
        fp_only = pm.fp_only_concepts[0]
        self.assertEqual((fp_only['cui'], fp_only['concept_name'], fp_only['fps']), ('C003', 'name-C003', 2))
        self.assertEqual(len(fp_only['fp_examples']), 2)


class EmptyExportTests(TestCase):
    def test_handles_empty_documents_without_error(self):
        export = {'projects': [{'id': 1, 'name': 'empty', 'documents': [],
                                'meta_anno_defs': []}]}
        pm = ProjectMetrics(export, cat=None)
        self.assertEqual(pm.annotations, [])
        # annotation_df on empty annotations raises; just check the helpers
        # that should still work.
        self.assertEqual(pm.projects2names[1], 'empty')
        self.assertEqual(pm.projects2doc_ids[1], [])
