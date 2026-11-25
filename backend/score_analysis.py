# MusicXML을 분석해 자동 스크롤에 쓰는 마디별 시간표를 만든다.
from math import isclose, isfinite
from xml.etree.ElementTree import Element, TreeBuilder
from xml.parsers import expat

from music21 import chord, exceptions21, stream
from music21.musicxml.xmlToM21 import MusicXMLImporter
from pydantic import BaseModel


class InvalidXml(ValueError):
    pass


class UnsupportedScore(ValueError):
    pass


class MeasureTiming(BaseModel):
    index: int
    label: str | None
    startQuarter: float
    durationQuarters: float
    rhythm: list[tuple[float, float, bool]]


class ScoreAnalysis(BaseModel):
    measureCount: int
    referencePart: str
    measures: list[MeasureTiming]
    warnings: list[str]


def parse_xml(data: bytes) -> Element:
    # 외부 DTD는 읽지 않고, 파싱한 XML 요소만 music21에 전달한다.
    parser = expat.ParserCreate(namespace_separator="}")
    builder = TreeBuilder()
    depth = 0

    def start_element(name, attributes):
        nonlocal depth
        depth += 1
        if depth > 64:
            raise InvalidXml
        builder.start(name, attributes)

    def end_element(name):
        nonlocal depth
        builder.end(name)
        depth -= 1

    def check_doctype(name, system_id, public_id, has_internal_subset):
        # 파일 안에서 엔터티를 정의할 수 있는 내부 DTD를 거부한다.
        if has_internal_subset:
            raise InvalidXml

    parser.StartElementHandler = start_element
    parser.EndElementHandler = end_element
    parser.CharacterDataHandler = builder.data
    parser.StartDoctypeDeclHandler = check_doctype
    parser.ExternalEntityRefHandler = lambda *_: 0
    try:
        parser.Parse(data, True)
    except (expat.ExpatError, LookupError, ValueError) as exc:
        raise InvalidXml from exc
    return builder.close()


def analyze_score(data: bytes) -> ScoreAnalysis:
    root = parse_xml(data)
    parts = root.findall("part")
    if root.tag != "score-partwise" or len(parts) != 1:
        raise UnsupportedScore
    source_part = parts[0]
    part_id = source_part.get("id")
    source_measures = source_part.findall("measure")
    if not part_id or not source_measures:
        raise UnsupportedScore

    # 단일 스태프에서 각 성부의 음표 위치를 마디 시간으로 비교한다.
    if (
        any(node.text != "1" for node in source_part.findall("measure/attributes/staves"))
        or any(node.text != "1" for node in source_part.findall("measure/note/staff"))
        or source_part.find("measure/note/grace") is not None
    ):
        raise UnsupportedScore

    # music21이 해석한 마디 수를 원본과 비교한 뒤 순서대로 짝짓는다.
    try:
        score = MusicXMLImporter().xmlRootToScore(root)
    except (exceptions21.Music21Exception, ValueError, TypeError, KeyError,
            AttributeError, IndexError, ArithmeticError) as exc:
        raise UnsupportedScore from exc
    if len(score.parts) != 1:
        raise UnsupportedScore
    part = score.parts[0]
    measures = list(part.getElementsByClass(stream.Measure))
    if len(measures) != len(source_measures):
        raise UnsupportedScore

    result = []
    start = 0.0
    # divisions는 4분음표 하나에 해당하는 MusicXML 길이 단위 수다. 새 값이 나오기 전까지 유지한다.
    divisions = 1.0
    for index, (measure, source) in enumerate(zip(measures, source_measures, strict=True)):
        declared_divisions = source.findall("attributes/divisions")
        if declared_divisions:
            if len(declared_divisions) != 1:
                raise UnsupportedScore
            for child in source:
                if child.tag in {"note", "backup", "forward"}:
                    raise UnsupportedScore
                if child.tag == "attributes" and child.find("divisions") is not None:
                    divisions = positive_number(declared_divisions[0].text)
                    break

        # 못갖춘마디도 반영하도록 실제 길이를 사용하고, 시작 위치가 누적 길이와 맞는지 확인한다.
        duration = float(measure.duration.quarterLength)
        offset = float(measure.getOffsetBySite(part))
        if not isfinite(duration) or duration <= 0 or not isclose(offset, start, rel_tol=0, abs_tol=1e-8):
            raise UnsupportedScore

        rhythm, source_duration = read_measure_rhythm(source, divisions)
        events = []
        for event in measure.flatten().notesAndRests:
            notes = event.notes if isinstance(event, chord.ChordBase) else (event,)
            for note in notes:
                # 화음 안의 음은 같은 위치에 시작하지만 길이는 서로 다를 수 있다.
                length = float(note.duration.quarterLength)
                if not isfinite(length) or length <= 0:
                    raise UnsupportedScore
                events.append((float(event.offset), length, note.isRest))
        events.sort()
        if (
            not rhythm or len(events) != len(rhythm)
            or not isclose(source_duration, duration, rel_tol=0, abs_tol=1e-8)
            or any(
                event_rest != rest
                or not isclose(event_offset, offset, rel_tol=0, abs_tol=1e-8)
                or not isclose(event_length, length, rel_tol=0, abs_tol=1e-8)
                for (event_offset, event_length, event_rest), (offset, length, rest)
                in zip(events, rhythm, strict=True)
            )
        ):
            raise UnsupportedScore

        # index는 기보 순서이고, label은 중복될 수 있는 원본 마디 번호다.
        result.append(MeasureTiming(
            index=index, label=source.get("number"), startQuarter=start,
            durationQuarters=duration, rhythm=rhythm,
        ))
        start += duration

    return ScoreAnalysis(
        measureCount=len(result), referencePart=part_id, measures=result, warnings=[],
    )


def read_measure_rhythm(source: Element, divisions: float):
    rhythm: list[tuple[float, float, bool]] = []
    cursor = 0.0
    end = 0.0
    chord_start: float | None = None
    for child in source:
        if child.tag not in {"note", "backup", "forward"}:
            continue
        length = positive_number(child.findtext("duration"))
        if child.tag == "note":
            if child.find("chord") is None:
                chord_start = cursor
                cursor += length
            if chord_start is None:
                raise UnsupportedScore
            rhythm.append((chord_start / divisions, length / divisions, child.find("rest") is not None))
            end = max(end, chord_start + length)
        else:
            chord_start = None
            cursor += length if child.tag == "forward" else -length
            if cursor < 0:
                raise UnsupportedScore
            end = max(end, cursor)
    return sorted(rhythm), end / divisions


def positive_number(value: str | None) -> float:
    try:
        number = float(value or "")
    except ValueError as exc:
        raise UnsupportedScore from exc
    if not isfinite(number) or number <= 0:
        raise UnsupportedScore
    return number
