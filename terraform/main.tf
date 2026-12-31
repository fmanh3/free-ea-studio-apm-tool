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

variable "instance_id" {
  type        = string
  description = "Unikt instans-ID för isolerad single-tenant-instans (ADR 0023), t.ex. dev, prod, kund-nord"
  default     = "dev"
  validation {
    condition     = can(regex("^[a-z0-9][a-z0-9-]{0,17}$", var.instance_id)) && !endswith(var.instance_id, "-")
    error_message = "instance_id måste matcha ^[a-z0-9][a-z0-9-]{0,17}$ utan avslutande bindestreck (max 18 tecken för GCP SA-gräns)."
  }
}

variable "app_env" {
  type        = string
  description = "Logisk miljöidentitet skild från NODE_ENV (local | development | staging | production)"
  default     = "development"
  validation {
    condition     = contains(["local", "development", "staging", "production"], var.app_env)
    error_message = "app_env måste vara local, development, staging eller production."
  }
}

variable "min_instances" {
  type        = string
  description = "Minimum number of Cloud Run instances (0 = scale-to-zero, 1 = warm without cold starts)"
  default     = "0"
}

variable "service_name" {
  type        = string
  description = "Optional explicit Cloud Run service name (defaults to free-apm-app for dev, else free-apm-<instance_id>)"
  default     = ""
}

variable "service_account_id" {
  type        = string
  description = "Optional explicit GCP Service Account ID (defaults to free-apm-sa for dev, else free-apm-<instance_id>-sa)"
  default     = ""
}

variable "database_url_secret_id" {
  type        = string
  description = "Optional GCP Secret Manager secret_id in the project for DATABASE_URL"
  default     = ""
}

variable "session_secret_id" {
  type        = string
  description = "Optional GCP Secret Manager secret_id in the project for SESSION_SECRET"
  default     = ""
}

variable "app_shared_password_secret_id" {
  type        = string
  description = "Optional GCP Secret Manager secret_id in the project for APP_SHARED_PASSWORD"
  default     = ""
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

variable "root_admin_emails" {
  type        = string
  description = "Comma-separated list of immutable Root admin emails bootstrapped at instance startup (ADR 0028)"
  default     = ""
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

locals {
  effective_service_name = var.service_name != "" ? var.service_name : (var.instance_id == "dev" ? "free-apm-app" : "free-apm-${var.instance_id}")
  effective_sa_id        = var.service_account_id != "" ? var.service_account_id : (var.instance_id == "dev" ? "free-apm-sa" : "free-apm-${var.instance_id}-sa")

  secret_env_refs = {
    for env_name, secret_id in {
      DATABASE_URL        = var.database_url_secret_id
      SESSION_SECRET      = var.session_secret_id
      APP_SHARED_PASSWORD = var.app_shared_password_secret_id
    } : env_name => secret_id if secret_id != ""
  }

  plain_secret_envs = {
    for env_name, env_val in {
      APP_SHARED_PASSWORD = var.app_shared_password
      SESSION_SECRET      = var.session_secret
      DATABASE_URL        = var.database_url
    } : env_name => env_val if !contains(keys(local.secret_env_refs), env_name)
  }
}

# 1. Dedicated Service Account for the Cloud Run App (ADC with Least Privilege)
resource "google_service_account" "free_apm_sa" {
  account_id   = local.effective_sa_id
  display_name = var.instance_id == "dev" ? "Dedicated Service Account for Free APM Cloud Run App" : "Dedicated Service Account for Free APM (${var.instance_id})"
}

resource "google_project_iam_member" "vertex_ai_user" {
  project = var.gcp_project_id
  role    = "roles/aiplatform.user"
  member  = "serviceAccount:${google_service_account.free_apm_sa.email}"
}

resource "google_secret_manager_secret_iam_member" "instance_secret_accessor" {
  for_each  = local.secret_env_refs
  project   = var.gcp_project_id
  secret_id = each.value
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.free_apm_sa.email}"
}

# 2. Google Cloud Run Service for the Unified App (Static Frontend + Express API + Yjs WS)
resource "google_cloud_run_service" "free_apm_app" {
  name                       = local.effective_service_name
  location                   = var.gcp_region
  autogenerate_revision_name = true
  depends_on                 = [google_secret_manager_secret_iam_member.instance_secret_accessor]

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
          name  = "APP_ENV"
          value = var.app_env
        }
        env {
          name  = "INSTANCE_ID"
          value = var.instance_id
        }
        env {
          name  = "APP_RELEASE_SHA"
          value = var.image_tag
        }
        dynamic "env" {
          for_each = local.plain_secret_envs
          content {
            name  = env.key
            value = env.value
          }
        }
        dynamic "env" {
          for_each = local.secret_env_refs
          content {
            name = env.key
            value_from {
              secret_key_ref {
                name = env.value
                key  = "latest"
              }
            }
          }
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
          name  = "ROOT_ADMIN_EMAILS"
          value = var.root_admin_emails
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
        "autoscaling.knative.dev/minScale"   = var.min_instances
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

output "instance_identity" {
  value = {
    instance_id           = var.instance_id
    app_env               = var.app_env
    service_name          = google_cloud_run_service.free_apm_app.name
    service_account_email = google_service_account.free_apm_sa.email
  }
  description = "Non-sensitive identity metadata for the deployed single-tenant instance (ADR 0023)"
}
