from django.urls import path
from routing.views import health, analyze_routes
urlpatterns = [path('api/health/', health), path('api/analyze/', analyze_routes)]
