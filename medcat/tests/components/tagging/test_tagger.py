from medcat.cdb import CDB
from medcat.components.tagging import tagger
from medcat.components import types
from medcat.config import Config
from medcat.tokenizing.regex_impl.tokenizer import (
    Document, RegexTokenizer, Token)
from medcat.vocab import Vocab

import re
import unittest

from ..helper import ComponentInitTests


class TaggerInitTests(ComponentInitTests, unittest.TestCase):
    comp_type = types.CoreComponentType.tagging
    default_cls = tagger.TagAndSkipTagger
    default_creator = tagger.TagAndSkipTagger.create_new_component
    module = tagger


class TaggerDiacriticsTests(unittest.TestCase):
    ACCENTED = ("úlcera", "Ödem", "épilepsie")

    def _get_skipped(self, text: str, diacritics: bool) -> list[str]:
        config = Config()
        config.general.diacritics = diacritics
        doc = Document(text)
        for index, match in enumerate(re.finditer(r"\S+", text)):
            word = match.group()
            doc._tokens.append(Token(
                doc, word, word, match.start(), index, False, False))
        comp = tagger.TagAndSkipTagger.create_new_component(
            config.components.tagging, RegexTokenizer(), CDB(config),
            Vocab(), None)
        comp(doc)
        for tkn in doc:
            self.assertEqual(tkn.base.is_punctuation, tkn.to_skip)
        return [tkn.base.text for tkn in doc if tkn.to_skip]

    def test_keeps_words_starting_with_diacritic(self):
        self.assertEqual(
            self._get_skipped(" ".join(self.ACCENTED), True), [])

    def test_still_skips_punctuation_with_diacritics(self):
        punct = [",", "(", "×", "÷", "¿"]
        self.assertEqual(self._get_skipped(" ".join(punct), True), punct)

    def test_default_is_unchanged(self):
        self.assertEqual(
            self._get_skipped(" ".join(self.ACCENTED), False),
            list(self.ACCENTED))
