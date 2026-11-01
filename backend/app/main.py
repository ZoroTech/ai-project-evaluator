from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .api import (
    academic, admin, announcements, auth, coordinator, evaluations, groups,
    notifications, projects, recommendation_ideas, recommendations, roster,
    sponsored, students, teachers, uploads,
)
from .core.config import FRONTEND_ORIGINS

app = FastAPI(
    title="AI Project Evaluator",
    description="Institutional mini-project evaluation platform: proposals, "
                "groups, milestones, evaluations, and AI-assisted review.",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=FRONTEND_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

for router in (
    auth.router, students.router, teachers.router, projects.router,
    evaluations.router, evaluations.final_router, recommendations.router, recommendation_ideas.router, uploads.router, groups.router,
    roster.router, notifications.router, announcements.router, sponsored.router,
    admin.router, coordinator.router, academic.router,
):
    app.include_router(router)


@app.get("/health")
def health():
    return {"status": "ok", "service": "ai-project-evaluator"}


@app.get("/")
def root():
    return {"service": "AI Project Evaluator API", "docs": "/docs", "health": "/health"}
