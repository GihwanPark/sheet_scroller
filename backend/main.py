from logging import getLogger
from os import getenv
from pathlib import PurePath

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile
from starlette.formparsers import MultiPartException, MultiPartParser

from score_analysis import InvalidXml, ScoreAnalysis, UnsupportedScore, analyze_score

app = FastAPI()
logger = getLogger(__name__)
MAX_FILE_BYTES = 10 * 1024 * 1024
MAX_REQUEST_BYTES = MAX_FILE_BYTES + 16 * 1024


class AnalysisError(BaseModel):
    code: str
    message: str


class RequestTooLarge(MultiPartException):
    pass


def analysis_error(status: int, code: str, message: str) -> JSONResponse:
    error = AnalysisError(code=code, message=message)
    return JSONResponse(status_code=status, content=error.model_dump())


async def limited_upload(request: Request):
    received = 0
    async for chunk in request.stream():
        received += len(chunk)
        if received > MAX_REQUEST_BYTES:
            raise RequestTooLarge("MusicXML upload exceeds the request limit.")
        yield chunk

cors_origins = [
    origin.strip()
    for origin in getenv(
        "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
    ).split(",")
    if origin.strip()
]

# React 개발 서버와 통신 허용
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/")
def root():
    return {"message": "FastAPI 서버 실행 성공!"}

@app.get("/api/health")
def health_check():
    return {"status": "ok"}


@app.post(
    "/api/scores/analyze",
    response_model=ScoreAnalysis,
    responses={status: {"model": AnalysisError} for status in (400, 413, 422, 500)},
    openapi_extra={
        "requestBody": {"required": True, "content": {"multipart/form-data": {"schema": {
            "type": "object",
            "required": ["file"],
            "properties": {"file": {"type": "string", "format": "binary"}},
        }}}},
    },
)
async def analyze(request: Request):
    content_type = request.headers.get("content-type", "").partition(";")[0].strip().lower()
    invalid_upload = "multipart/form-data 형식으로 file 필드에 악보 파일 하나를 첨부해 주세요."
    too_large = "MusicXML 파일 크기는 10 MiB 이하여야 합니다."
    if content_type != "multipart/form-data":
        return analysis_error(400, "INVALID_FILE", invalid_upload)

    try:
        form = await MultiPartParser(
            request.headers, limited_upload(request), max_files=1, max_fields=0,
        ).parse()
        try:
            file = form.get("file")
            if not isinstance(file, UploadFile):
                return analysis_error(400, "INVALID_FILE", invalid_upload)
            if PurePath(file.filename or "").suffix.lower() not in {".musicxml", ".xml"}:
                return analysis_error(400, "INVALID_FILE", ".musicxml 또는 .xml 파일을 선택해 주세요.")
            data = await file.read(MAX_FILE_BYTES + 1)
        finally:
            await form.close()

        if len(data) > MAX_FILE_BYTES:
            return analysis_error(413, "FILE_TOO_LARGE", too_large)
        if not data.strip():
            return analysis_error(400, "INVALID_FILE", "파일이 비어 있습니다.")
        return await run_in_threadpool(analyze_score, data)
    except RequestTooLarge:
        return analysis_error(413, "FILE_TOO_LARGE", too_large)
    except MultiPartException:
        return analysis_error(400, "INVALID_FILE", invalid_upload)
    except InvalidXml:
        return analysis_error(400, "INVALID_FILE", "올바르고 안전한 MusicXML 파일을 읽을 수 없습니다.")
    except UnsupportedScore:
        return analysis_error(422, "UNSUPPORTED_SCORE", "이 MusicXML 구조에서는 마디를 분석할 수 없습니다.")
    except Exception as exc:
        logger.error("Score analysis failed (%s)", type(exc).__name__)
        return analysis_error(500, "ANALYSIS_FAILED", "악보 분석 중 서버 오류가 발생했습니다.")
