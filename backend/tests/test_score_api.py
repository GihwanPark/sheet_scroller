"""HTTP contract tests. Start the backend and set SCORE_TEST_URL if needed."""

import http.client
import json
import os
import unittest
from urllib.parse import urlsplit

from Phase2Test import EXPECTED, PHASE, analyze


BASE_URL = urlsplit(os.environ.get("SCORE_TEST_URL", "http://127.0.0.1:8000"))
BOUNDARY = "sheet-scroller-test"


def post_score(data, filename="test.musicxml", field="file", *, chunked=False):
    start = (
        f"--{BOUNDARY}\r\n"
        f'Content-Disposition: form-data; name="{field}"; filename="{filename}"\r\n'
        "Content-Type: application/xml\r\n\r\n"
    ).encode()
    end = f"\r\n--{BOUNDARY}--\r\n".encode()
    body = iter((start, data, end)) if chunked else start + data + end
    connection_class = http.client.HTTPSConnection if BASE_URL.scheme == "https" else http.client.HTTPConnection
    connection = connection_class(BASE_URL.hostname, BASE_URL.port, timeout=30)
    try:
        connection.request(
            "POST", "/api/scores/analyze", body,
            {"Content-Type": f"multipart/form-data; boundary={BOUNDARY}"},
            encode_chunked=chunked,
        )
        response = connection.getresponse()
        return response.status, json.loads(response.read())
    finally:
        connection.close()


class ScoreApiTests(unittest.TestCase):
    def assert_error(self, status, code, data, **kwargs):
        actual, body = post_score(data, **kwargs)
        self.assertEqual(actual, status, body)
        self.assertEqual(set(body), {"code", "message"})
        self.assertEqual(body["code"], code)
        self.assertTrue(body["message"])

    # 박자와 못갖춘마디의 길이, 순서, 리듬이 API 응답에 그대로 담기는지 확인하는 테스트.
    def test_phase_2_scores(self):
        for name, durations in EXPECTED.items():
            with self.subTest(name=name):
                path = PHASE / "fixtures" / f"{name}.musicxml"
                status, body = post_score(path.read_bytes(), filename=path.name)
                self.assertEqual(status, 200, body)
                expected = analyze(path, *durations)
                for row in expected["measures"]:
                    row["rhythm"] = row.pop("events")
                    del row["music21Label"], row["nominalQuarters"]
                self.assertEqual(body, expected)

    def test_external_musicxml_doctype_and_xml_extension(self):
        data = (PHASE / "fixtures" / "pickup.musicxml").read_bytes()
        data = data.replace(b"<score-partwise", b'<!DOCTYPE score-partwise SYSTEM "urn:test">\n<score-partwise', 1)
        status, body = post_score(data, filename="pickup.XML")
        self.assertEqual(status, 200, body)
        self.assertEqual(body["measures"][0]["durationQuarters"], 1)

    def test_invalid_uploads(self):
        self.assert_error(400, "INVALID_FILE", b"")
        self.assert_error(400, "INVALID_FILE", b"<score-partwise")
        self.assert_error(400, "INVALID_FILE", b"<score-partwise/>", filename="test.mxl")
        self.assert_error(400, "INVALID_FILE", b"<score-partwise/>", field="other")

    def test_entity_declarations_are_rejected(self):
        self.assert_error(
            400, "INVALID_FILE",
            b'<!DOCTYPE score-partwise [<!ENTITY example "ignored">]><score-partwise/>',
        )

    # 정확히 10 MiB는 허용하고 파일과 스트림 요청의 초과 입력을 거부하는 테스트.
    def test_size_limits(self):
        limit = 10 * 1024 * 1024
        data = (PHASE / "fixtures" / "pickup.musicxml").read_bytes()
        status, body = post_score(data.ljust(limit, b" "))
        self.assertEqual(status, 200, body)
        self.assert_error(413, "FILE_TOO_LARGE", b"x" * (limit + 1))
        self.assert_error(413, "FILE_TOO_LARGE", b"x" * (limit + 32 * 1024), chunked=True)

    def test_unsupported_scores(self):
        self.assert_error(422, "UNSUPPORTED_SCORE", b"<score-timewise/>")
        data = (PHASE / "fixtures" / "pickup.musicxml").read_bytes()
        self.assert_error(422, "UNSUPPORTED_SCORE", data.replace(b"<note>", b"<note><staff>2</staff>", 1))

    def test_drum_chords_voices_and_tuplets(self):
        data = (PHASE / "fixtures" / "drum-rhythm.musicxml").read_bytes()
        status, body = post_score(data)
        self.assertEqual(status, 200, body)
        self.assertEqual(body["measureCount"], 8)
        measures = body["measures"]
        self.assertEqual([m["startQuarter"] for m in measures], list(range(0, 32, 4)))
        self.assertEqual([m["durationQuarters"] for m in measures], [4] * 8)
        self.assertEqual(measures[0]["rhythm"], [[0, 4, False], [0, 4, False]])
        self.assertEqual(measures[1]["rhythm"], [[0, 2, False], [0, 4, False], [2, 2, True]])
        self.assertEqual(measures[2]["rhythm"], [
            [0, 1 / 3, False], [1 / 3, 1 / 3, False], [2 / 3, 1 / 3, False], [1, 3, True],
        ])
        self.assertEqual(measures[3]["rhythm"], measures[0]["rhythm"])
        self.assertEqual([m["rhythm"] for m in measures[4:]], [[[0, 4, True]]] * 4)
        self.assert_error(422, "UNSUPPORTED_SCORE", data.replace(
            b"<backup><duration>12</duration>", b"<backup><duration>13</duration>", 1,
        ))


if __name__ == "__main__":
    unittest.main()
