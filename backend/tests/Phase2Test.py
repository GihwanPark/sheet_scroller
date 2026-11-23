"""Verify the repository's single-part, single-voice fixtures with music21."""

import json
from pathlib import Path
from xml.etree import ElementTree

from music21 import __version__, converter, stream


PHASE = Path(__file__).resolve().parents[2] / "frontend" / "tests"
EXPECTED = {
    "four-four": ([4] * 8, [4] * 8),
    "three-four": ([3] * 3, [3] * 3),
    "six-eight": ([3] * 3, [3] * 3),
    "pickup": ([1, 4, 4], [4] * 3),
}


def analyze(path, expected_durations, expected_nominal):
    xml = path.read_text(encoding="utf-8")
    source_part, = ElementTree.fromstring(xml).findall("./part")
    source_measures = source_part.findall("measure")
    score = converter.parseData(xml, format="musicxml")
    part, = score.parts
    measures = list(part.getElementsByClass(stream.Measure))
    assert len(measures) == len(source_measures) == len(expected_durations), path

    result = []
    start = 0
    for index, (measure, source) in enumerate(zip(measures, source_measures, strict=True)):
        duration = float(measure.duration.quarterLength)
        nominal = float(measure.barDuration.quarterLength)
        assert duration == expected_durations[index], (path, index, duration)
        assert nominal == expected_nominal[index], (path, index, nominal)
        assert measure.getOffsetBySite(part) == start, (path, index, start)

        events = [
            [float(event.offset), float(event.duration.quarterLength), event.isRest]
            for event in measure.notesAndRests
        ]
        source_events = []
        onset = 0
        # Each fixture declares divisions=2 and has one event at a time.
        for note in source.findall("note"):
            length = int(note.findtext("duration")) / 2
            source_events.append([onset, length, note.find("rest") is not None])
            onset += length
        assert events and events == source_events and onset == duration, (path, index)

        result.append(dict(
            index=index,
            label=source.attrib["number"],
            music21Label=measure.measureNumberWithSuffix(),
            startQuarter=start,
            durationQuarters=duration,
            nominalQuarters=nominal,
            events=events,
        ))
        start += duration

    assert len({tuple(map(tuple, row["events"])) for row in result}) == len(result), path
    return dict(measureCount=len(result), referencePart=source_part.attrib["id"],
                measures=result, warnings=[])


if __name__ == "__main__":
    cases = {
        name: analyze(PHASE / "fixtures" / f"{name}.musicxml", *expected)
        for name, expected in EXPECTED.items()
    }
    output = PHASE / "analysis.local"
    output.write_text(json.dumps(dict(music21=__version__, cases=cases), indent=2),
                      encoding="utf-8")
    print(f"music21 {__version__}: {len(cases)} fixtures passed -> {output}")
