import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.services.language_utils import language_instruction
from app.services.llm_provider import _extract_system_prompt


class LanguageInstructionTests(unittest.TestCase):
    def test_extract_system_prompt_locks_language(self):
        # Test English
        prompt_en = _extract_system_prompt("This is a question.\n\nLanguage requirement: answer in English. Preserve code...")
        self.assertIn("MUST write your entire response (headings, explanations, summaries, comments, etc.) in English", prompt_en)
        self.assertIn("written entirely in English", prompt_en)
        
        # Test Spanish
        prompt_es = _extract_system_prompt("This is a question.\n\nLanguage requirement: answer in Spanish. Preserve code...")
        self.assertIn("MUST write your entire response (headings, explanations, summaries, comments, etc.) in Spanish", prompt_es)
        self.assertIn("written entirely in Spanish", prompt_es)
    def test_auto_language_with_english_message_requires_english(self):
        instruction = language_instruction("Explain the project structure", "auto")

        self.assertIn("answer in English", instruction)
        self.assertNotIn("same language as the user's message", instruction)

    def test_selected_language_prioritizes_meaning_structure_and_code_safety(self):
        instruction = language_instruction("Explain index.html", "hi")

        self.assertIn("Hindi", instruction)
        self.assertIn("Preserve the meaning", instruction)
        self.assertIn("natural, fluent wording", instruction)
        self.assertIn("short sections", instruction)
        self.assertIn("specific bullets", instruction)
        self.assertIn("Do not translate or rewrite code symbols", instruction)


    def test_auto_language_with_various_non_latin_scripts(self):
        # Arabic: "كيف حالك"
        self.assertIn("answer in Arabic", language_instruction("كيف حالك", "auto"))
        # Chinese: "你好"
        self.assertIn("answer in Chinese", language_instruction("你好", "auto"))
        # Japanese: "こんにちは"
        self.assertIn("answer in Japanese", language_instruction("こんにちは", "auto"))
        # Korean: "안녕하세요"
        self.assertIn("answer in Korean", language_instruction("안녕하세요", "auto"))
        # Tamil: "வணக்கம்"
        self.assertIn("answer in Tamil", language_instruction("வணக்கம்", "auto"))
        # Telugu: "నమస్కారం"
        self.assertIn("answer in Telugu", language_instruction("నమస్కారం", "auto"))
        # Gujarati: "નમસ્તે"
        self.assertIn("answer in Gujarati", language_instruction("નમસ્તે", "auto"))
        # Bengali: "হ্যালো"
        self.assertIn("answer in Bengali", language_instruction("হ্যালো", "auto"))
        # Hindi: "नमस्ते"
        self.assertIn("answer in Hindi", language_instruction("नमस्ते", "auto"))


if __name__ == "__main__":
    unittest.main()
