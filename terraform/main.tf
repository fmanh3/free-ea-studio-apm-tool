terraform {
  required_version = ">= 1.5.0"
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 8.12"
    }
  }
  backend "gcs" {
    bucket = "joakim-hansson-lab-tfstate"
    prefix = "free-apm-tool"
  }
}

provider "google" {
  project = var.gcp_project_id
  region  = var.gcp_region
}

variable "gcp_project_id" {
  type        = string
  description = "The Google Cloud Project ID"
  default     = "joakim-hansson-lab"
}

variable "gcp_region" {
  type        = string
  description = "The GCP region to deploy resources"
  default     = "europe-west1"
}

variable "image_tag" {
  type        = string
  description = "Immutable container image tag (commit SHA) deployed to Cloud Run"
  default     = "latest"
}

variable "max_instances" {
  type        = string
  description = "Maximum number of Cloud Run instances (multi-instance Yjs sync is supported via PostgreSQL LISTEN/NOTIFY; kept at 1 by default for prototype cost control)"
  default     = "1"
}

variable "google_client_id" {
  type        = string
  description = "The Google OAuth 2.0 Client ID for SSO. Leave empty to disable Google SSO."
  default     = "625737625145-brcjkifl637ev46iqe8c7g47vt3m4vsa.apps.googleusercontent.com"
}

variable "allowed_domains" {
  type        = string
  description = "Comma-separated list of allowed email domains for Google SSO"
  default     = "example.org"
}

variable "app_shared_password" {
  type        = string
  description = "Shared team fallback password injected via CI/CD secrets"
  sensitive   = true
  default     = ""
}

variable "session_secret" {
  type        = string
  description = "HMAC-SHA256 signing secret for Cloud Run session tokens"
  sensitive   = true
  default     = ""
}

variable "database_url" {
  type        = string
  description = "PostgreSQL connection string (Neon Lakebase Postgres)"
  sensitive   = true
  default     = ""
}

variable "vertex_ai_model" {
  type        = string
  description = "Default Vertex AI Gemini model identifier"
  default     = "gemini-2.5-flash"
}

variable "oidc_issuer" {
  type        = string
  description = "Standardized OIDC issuer URL (ADR 0012)"
  default     = "https://accounts.google.com"
}

variable "oidc_audience" {
  type        = string
  description = "OIDC audience / client ID (defaults to google_client_id when empty)"
  default     = ""
}

variable "oidc_jwks_uri" {
  type        = string
  description = "Optional explicit JWKS URI for OIDC verification"
  default     = ""
}

variable "llm_provider" {
  type        = string
  description = "LLM provider mode for AURA Copilot: vertex, openai-compatible, or disabled"
  default     = "vertex"
}

variable "openai_base_url" {
  type        = string
  description = "Base URL when llm_provider is openai-compatible"
  default     = ""
}

variable "openai_model" {
  type        = string
  description = "Model name when llm_provider is openai-compatible"
  default     = "gpt-4o-mini"
}

# 1. Dedicated Service Account for the Cloud Run App (ADC with Least Privilege)
resource "google_service_account" "free_apm_sa" {
  account_id   = "free-apm-sa"
  display_name = "Dedicated Service Account for Free APM Cloud Run App"
}

resource "google_project_iam_member" "vertex_ai_user" {
  project = var.gcp_project_id
  role    = "roles/aiplatform.user"
  member  = "serviceAccount:${google_service_account.free_apm_sa.email}"
}

# 2. Google Cloud Run Service for the Unified App (Static Frontend + Express API + Yjs WS)
resource "google_cloud_run_service" "free_apm_app" {
  name                       = "free-apm-app"
  location                   = var.gcp_region
  autogenerate_revision_name = true

  template {
    spec {
      service_account_name  = google_service_account.free_apm_sa.email
      container_concurrency = 80
      timeout_seconds       = 300

      containers {
        image = "europe-west1-docker.pkg.dev/${var.gcp_project_id}/cloud-run-source-deploy/free-apm-app:${var.image_tag}"

        ports {
          name           = "http1"
          container_port = 8080
        }

        resources {
          limits = {
            cpu    = "1000m"
            memory = "512Mi"
          }
        }

        startup_probe {
          http_get {
            path = "/readyz"
            port = 8080
          }
          initial_delay_seconds = 2
          period_seconds        = 10
          timeout_seconds       = 10
          failure_threshold     = 12
        }

        liveness_probe {
          http_get {
            path = "/livez"
            port = 8080
          }
          initial_delay_seconds = 15
          period_seconds        = 30
          timeout_seconds       = 5
          failure_threshold     = 3
        }

        # Note (ADR 0022): Static MCP_API_KEY is intentionally omitted in public Cloud Run
        # production; authenticated users mint short-lived scoped tokens via POST /api/auth/mcp-token.
        env {
          name  = "NODE_ENV"
          value = "production"
        }
        env {
          name  = "APP_SHARED_PASSWORD"
          value = var.app_shared_password
        }
        env {
          name  = "SESSION_SECRET"
          value = var.session_secret
        }
        env {
          name  = "DATABASE_URL"
          value = var.database_url
        }
        env {
          name  = "GOOGLE_CLIENT_ID"
          value = var.google_client_id
        }
        env {
          name  = "ALLOWED_DOMAINS"
          value = var.allowed_domains
        }
        env {
          name  = "VERTEX_AI_MODEL"
          value = var.vertex_ai_model
        }
        env {
          name  = "OIDC_ISSUER"
          value = var.oidc_issuer
        }
        env {
          name  = "OIDC_AUDIENCE"
          value = var.oidc_audience
        }
        env {
          name  = "OIDC_JWKS_URI"
          value = var.oidc_jwks_uri
        }
        env {
          name  = "LLM_PROVIDER"
          value = var.llm_provider
        }
        env {
          name  = "OPENAI_BASE_URL"
          value = var.openai_base_url
        }
        env {
          name  = "OPENAI_MODEL"
          value = var.openai_model
        }
      }
    }

    metadata {
      annotations = {
        "autoscaling.knative.dev/minScale"   = "0"
        "autoscaling.knative.dev/maxScale"   = var.max_instances
        "run.googleapis.com/sessionAffinity" = "true"
      }
    }
  }

  traffic {
    percent         = 100
    latest_revision = true
  }
}

# Allow public HTTPS entry so the application's Google SSO / login gate is reachable
resource "google_cloud_run_service_iam_member" "public_access" {
  location = google_cloud_run_service.free_apm_app.location
  service  = google_cloud_run_service.free_apm_app.name
  role     = "roles/run.invoker"
  member   = "allUsers"
}

output "api_service_url" {
  value       = google_cloud_run_service.free_apm_app.status[0].url
  description = "The URL of the deployed Cloud Run Unified App"
}
