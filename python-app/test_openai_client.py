import sys
import types
import unittest
from unittest.mock import patch

# No installed worker dependencies or real API credentials are needed.
requests_stub = types.ModuleType('requests')
requests_stub.post = None
sys.modules.setdefault('requests', requests_stub)
from openai_client import generate_openai_text, BLOG_OUTPUT_SCHEMA


class OpenAIClientTests(unittest.TestCase):
    def response(self, body, ok=True, status=200):
        return types.SimpleNamespace(ok=ok, status_code=status, json=lambda: body)

    @patch.dict('os.environ', {'OPENAI_API_KEY': 'test-key', 'OPENAI_MODEL': 'test-model'})
    def test_request_and_structured_text(self):
        body = {'status': 'completed', 'output': [{'type': 'message', 'content': [{'type': 'output_text', 'text': 'Generated'}]}]}
        with patch('openai_client.requests.post', return_value=self.response(body)) as post:
            self.assertEqual(generate_openai_text('Prompt', BLOG_OUTPUT_SCHEMA), 'Generated')
            args, kwargs = post.call_args
            self.assertEqual(args[0], 'https://api.openai.com/v1/responses')
            self.assertEqual(kwargs['headers']['Authorization'], 'Bearer test-key')
            self.assertEqual(kwargs['json']['model'], 'test-model')
            self.assertFalse(kwargs['json']['store'])
            self.assertTrue(kwargs['json']['text']['format']['strict'])

    @patch.dict('os.environ', {'OPENAI_API_KEY': 'test-key'})
    def test_bad_responses_are_not_published(self):
        cases = [
            ({'status': 'incomplete'}, True, 200),
            ({'status': 'completed', 'output': []}, True, 200),
            ({'status': 'completed', 'output': [{'type': 'message', 'content': [{'type': 'refusal'}]}]}, True, 200),
            ({'error': {'message': 'Invalid API key'}}, False, 401),
        ]
        for body, ok, status in cases:
            with patch('openai_client.requests.post', return_value=self.response(body, ok, status)):
                with self.assertRaises(RuntimeError):
                    generate_openai_text('Prompt')

    @patch.dict('os.environ', {}, clear=True)
    def test_missing_key_does_not_call_api(self):
        with patch('openai_client.requests.post') as post:
            with self.assertRaises(ValueError):
                generate_openai_text('Prompt')
            post.assert_not_called()


if __name__ == '__main__':
    unittest.main()
