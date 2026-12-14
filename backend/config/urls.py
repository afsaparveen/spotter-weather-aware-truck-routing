from django.urls import path, re_path
from django.http import HttpResponse, Http404
from pathlib import Path

from routing.views import health, analyze_routes

BASE_DIR = Path(__file__).resolve().parent.parent.parent
FRONTEND_INDEX = BASE_DIR / "frontend" / "dist" / "index.html"


def serve_react_app(request):
    if not FRONTEND_INDEX.exists():
        raise Http404("Frontend build not found. Please build the React application.")

    return HttpResponse(
        FRONTEND_INDEX.read_text(encoding="utf-8"),
        content_type="text/html"
    )


urlpatterns = [
    path("api/health/", health),
    path("api/analyze/", analyze_routes),
    re_path(r"^(?!api/).*", serve_react_app),
]