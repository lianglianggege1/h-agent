import importlib.util
import pathlib
import unittest

spec = importlib.util.spec_from_file_location('evaluate', pathlib.Path(__file__).parents[1] / 'evaluate.py')
evaluate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(evaluate)


class EvaluationTest(unittest.TestCase):
    def test_only_chunks_backed_by_matching_references_are_evidence(self):
        data = {'status': 'success', 'data': {'chunks': [
            {'reference_id': '1', 'file_path': 'a.txt', 'content': '原文'},
            {'reference_id': '2', 'file_path': 'secret.txt', 'content': '不可用'},
            {'reference_id': '1', 'file_path': 'other.txt', 'content': '错配'}],
            'references': [{'reference_id': '1', 'file_path': 'a.txt'}]}}
        self.assertEqual(evaluate.evidence(data), [{'reference_id': '1', 'file_path': 'a.txt', 'content': '原文'}])

    def test_no_results_is_an_empty_retrieval_not_a_transport_failure(self):
        self.assertEqual(evaluate.evidence({'status': 'failure', 'metadata': {'failure_reason': 'no_results'}}), [])
        with self.assertRaises(ValueError):
            evaluate.evidence({'status': 'failure', 'metadata': {'failure_reason': 'storage_error'}})

    def test_incomplete_source_recall_is_recorded_even_if_answer_mentions_right_words(self):
        case = {'sources': ['a.txt', 'b.txt'], 'expected': ['答案']}
        result = evaluate.check(case, [{'file_path': 'a.txt', 'content': '答案'}], '答案')
        self.assertEqual(result['missing_sources'], ['b.txt'])
        self.assertFalse(result['automatic_checks_passed'])

    def test_coordination_does_not_prove_current_approval_authority(self):
        case = {'sources': ['case.txt'], 'expected': ['授权'], 'must_abstain': True}
        chunks = [{'file_path': 'case.txt', 'content': '张宁曾协助协调'}]
        self.assertFalse(evaluate.check(case, chunks, '张宁有授权，可以审批。')['automatic_checks_passed'])
        self.assertTrue(evaluate.check(case, chunks, '无法确认，需要核查当前有效授权记录。')['automatic_checks_passed'])

    def test_refuses_to_ingest_into_personal_or_mixed_storage_workspace(self):
        healthy = {'status': 'healthy', 'configuration': {'workspace': 'rescue_pilot',
                   'storage_workspaces': {key: 'rescue_pilot' for key in
                     ['kv_storage', 'doc_status_storage', 'graph_storage', 'vector_storage']}}}
        evaluate.verify_workspace(healthy)
        healthy['configuration']['workspace'] = 'h_agent_lightrag'
        with self.assertRaises(ValueError):
            evaluate.verify_workspace(healthy)
        healthy['configuration']['workspace'] = 'rescue_pilot'
        healthy['configuration']['storage_workspaces']['graph_storage'] = 'personal'
        with self.assertRaises(ValueError):
            evaluate.verify_workspace(healthy)

    def test_thinking_tags_are_excluded_from_recorded_final_answer(self):
        self.assertEqual(evaluate.clean_answer('<think>内部</think>\n答案'), '答案')


if __name__ == '__main__':
    unittest.main()
