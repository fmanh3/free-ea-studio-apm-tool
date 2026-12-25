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
    prefix = "free-apm-tool/fleet-control"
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
  description = "Immutable container image tag (commit SHA) deployed to free-apm-control"
  default     = "latest"
}

variable "service_name" {
  type        = string
  description = "Cloud Run service name for the Fleet Control Plane"
  default     = "free-apm-control"
}

variable "min_instances" {
  type        = string
  description = "Minimum number of Cloud Run instances (0 = scale-to-zero)"
  default     = "0"
}

variable "max_instances" {
  type        = string
  description = "Maximum number of Cloud Run instances"
  default     = "2"
}

variable "archive_bucket_name" {
  type        = string
  description = "GCS bucket storing SHA-256 verified customer offboarding archives"
  default     = "joakim-hansson-lab-tfstate"
}

variable "fleet_db_driver" {
  type        = string
  description = "Database provisioner driver for fleet instances (neon-project | postgres-logical-db)"
  default     = "neon-project"
  validation {
    condition     = contains(["neon-project", "postgres-logical-db"], var.fleet_db_driver)
    error_message = "fleet_db_driver måste vara 'neon-project' eller 'postgres-logical-db'."
  }
}

variable "neon_org_id" {
  type        = string
  description = "Optional Neon organization ID when provisioning projects under an org"
  default     = ""
}

variable "neon_region_id" {
  type        = string
  description = "Default Neon region ID for fleet database projects"
  default     = "aws-eu-central-1"
}

variable "fleet_app_image_repo" {
  type        = string
  description = "Artifact Registry repository URI for free-apm-app immutable release SHAs"
  default     = "europe-west1-docker.pkg.dev/joakim-hansson-lab/cloud-run-source-deploy/free-apm-app"
}

variable "fleet_default_release_sha" {
  type        = string
  description = "Optional default 40-char commit SHA prefilled in the admin UI"
  default     = ""
}

variable "auth_broker_url" {
  type        = string
  description = "Public origin URL of free-apm-control injected into provisioned fleet instances"
  default     = ""
}

variable "auth_broker_public_key" {
  type        = string
  description = "Base64 SPKI DER Ed25519 public key injected into provisioned fleet instances"
  default     = ""
}

variable "control_admin_emails" {
  type        = string
  description = "Comma-separated allowlist of administrator email addresses for free-apm-control"
  default     = ""
}

variable "google_client_id" {
  type        = string
  description = "Google OAuth 2.0 Client ID used by free-apm-control admin login and central SSO broker"
  default     = "625737625145-brcjkifl637ev46iqe8c7g47vt3m4vsa.apps.googleusercontent.com"
}

variable "oidc_issuer" {
  type        = string
  description = "Standardized OIDC issuer URL"
  default     = "https://accounts.google.com"
}

variable "oidc_audience" {
  type        = string
  description = "Optional explicit OIDC audience (defaults to google_client_id)"
  default     = ""
}

variable "oidc_jwks_uri" {
  type        = string
  description = "Optional explicit JWKS URI for OIDC verification"
  default     = ""
}

variable "control_database_url_secret_id" {
  type        = string
  description = "Optional Secret Manager secret_id for CONTROL_DATABASE_URL"
  default     = ""
}

variable "auth_broker_private_key_secret_id" {
  type        = string
  description = "Optional Secret Manager secret_id for AUTH_BROKER_PRIVATE_KEY"
  default     = ""
}

variable "reaper_bearer_token_secret_id" {
  type        = string
  description = "Optional Secret Manager secret_id for REAPER_BEARER_TOKEN"
  default     = ""
}

variable "neon_api_key_secret_id" {
  type        = string
  description = "Optional Secret Manager secret_id for NEON_API_KEY"
  default     = ""
}

variable "control_database_url" {
  type        = string
  description = "PostgreSQL connection string for free-apm-control catalog"
  sensitive   = true
  default     = ""
}

variable "auth_broker_private_key" {
  type        = string
  description = "Ed25519 private key (PKCS8 PEM or base64 DER) for signing 60s SSO broker tickets"
  sensitive   = true
  default     = ""
}

variable "reaper_bearer_token" {
  type        = string
  description = "Shared bearer token protecting POST /api/internal/reap-expired"
  sensitive   = true
  default     = ""
}

variable "neon_api_key" {
  type        = string
  description = "Neon REST API v2 key for neon-project provisioning"
  sensitive   = true
  default     = ""
}

locals {
  secret_env_refs = {
    for env_name, secret_id in {
      CONTROL_DATABASE_URL    = var.control_database_url_secret_id
      AUTH_BROKER_PRIVATE_KEY = var.auth_broker_private_key_secret_id
      REAPER_BEARER_TOKEN     = var.reaper_bearer_token_secret_id
      NEON_API_KEY            = var.neon_api_key_secret_id
    } : env_name => secret_id if secret_id != ""
  }

  plain_secret_envs = {
    for env_name, env_val in {
      CONTROL_DATABASE_URL    = var.control_database_url
      AUTH_BROKER_PRIVATE_KEY = var.auth_broker_private_key
      REAPER_BEARER_TOKEN     = var.reaper_bearer_token
      NEON_API_KEY            = var.neon_api_key
    } : env_name => env_val if !contains(keys(local.secret_env_refs), env_name)
  }
}

# 1. Shared Minimal Runtime Service Account for All Fleet Instances (ADR 0024)
# Avoids hitting GCP's 100-service-account quota when scaling ephem-* / cust-* instances.
resource "google_service_account" "instance_runtime_sa" {
  account_id   = "free-apm-instance-runtime-sa"
  display_name = "Shared Runtime Service Account for Free APM Fleet Instances"
}

resource "google_project_iam_member" "runtime_vertex_ai_user" {
  project = var.gcp_project_id
  role    = "roles/aiplatform.user"
  member  = "serviceAccount:${google_service_account.instance_runtime_sa.email}"
}

resource "google_project_iam_member" "runtime_artifactregistry_reader" {
  project = var.gcp_project_id
  role    = "roles/artifactregistry.reader"
  member  = "serviceAccount:${google_service_account.instance_runtime_sa.email}"
}

# 2. Dedicated Least-Privilege Service Account for free-apm-control
resource "google_service_account" "control_sa" {
  account_id   = "free-apm-control-sa"
  display_name = "Service Account for Free APM Fleet Control Plane"
}

resource "google_project_iam_member" "control_run_admin" {
  project = var.gcp_project_id
  role    = "roles/run.admin"
  member  = "serviceAccount:${google_service_account.control_sa.email}"
}

resource "google_project_iam_member" "control_artifactregistry_reader" {
  project = var.gcp_project_id
  role    = "roles/artifactregistry.reader"
  member  = "serviceAccount:${google_service_account.control_sa.email}"
}

resource "google_project_iam_member" "control_secretmanager_admin" {
  project = var.gcp_project_id
  role    = "roles/secretmanager.admin"
  member  = "serviceAccount:${google_service_account.control_sa.email}"
}

resource "google_service_account_iam_member" "control_act_as_runtime_sa" {
  service_account_id = google_service_account.instance_runtime_sa.name
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:${google_service_account.control_sa.email}"
}

resource "google_project_iam_member" "control_archive_bucket_admin" {
  project = var.gcp_project_id
  role    = "roles/storage.objectAdmin"
  member  = "serviceAccount:${google_service_account.control_sa.email}"
}

resource "google_secret_manager_secret_iam_member" "control_secret_accessor" {
  for_each  = local.secret_env_refs
  project   = var.gcp_project_id
  secret_id = each.value
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.control_sa.email}"
}

# 3. Google Cloud Run Service for free-apm-control (Admin Web App + Ed25519 SSO Broker + TTL Reaper)
resource "google_cloud_run_service" "free_apm_control" {
  name                       = var.service_name
  location                   = var.gcp_region
  autogenerate_revision_name = true
  depends_on = [
    google_project_iam_member.control_run_admin,
    google_project_iam_member.control_artifactregistry_reader,
    google_project_iam_member.control_secretmanager_admin,
    google_service_account_iam_member.control_act_as_runtime_sa,
    google_project_iam_member.control_archive_bucket_admin,
    google_secret_manager_secret_iam_member.control_secret_accessor
  ]

  template {
    spec {
      service_account_name  = google_service_account.control_sa.email
      container_concurrency = 40
      timeout_seconds       = 300

      containers {
        image = "europe-west1-docker.pkg.dev/${var.gcp_project_id}/cloud-run-source-deploy/free-apm-control:${var.image_tag}"

        ports {
          name           = "http1"
          container_port = 8090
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
            port = 8090
          }
          initial_delay_seconds = 2
          period_seconds        = 10
          timeout_seconds       = 10
          failure_threshold     = 12
        }

        liveness_probe {
          http_get {
            path = "/livez"
            port = 8090
          }
          initial_delay_seconds = 15
          period_seconds        = 30
          timeout_seconds       = 5
          failure_threshold     = 3
        }

        env {
          name  = "NODE_ENV"
          value = "production"
        }
        env {
          name  = "GCP_PROJECT_ID"
          value = var.gcp_project_id
        }
        env {
          name  = "GCP_REGION"
          value = var.gcp_region
        }
        env {
          name  = "FLEET_DB_DRIVER"
          value = var.fleet_db_driver
        }
        env {
          name  = "NEON_ORG_ID"
          value = var.neon_org_id
        }
        env {
          name  = "NEON_REGION_ID"
          value = var.neon_region_id
        }
        env {
          name  = "FLEET_APP_IMAGE_REPO"
          value = var.fleet_app_image_repo
        }
        env {
          name  = "FLEET_DEFAULT_RELEASE_SHA"
          value = var.fleet_default_release_sha
        }
        env {
          name  = "FLEET_RUNTIME_SA_EMAIL"
          value = google_service_account.instance_runtime_sa.email
        }
        env {
          name  = "FLEET_ARCHIVE_BUCKET"
          value = var.archive_bucket_name
        }
        env {
          name  = "AUTH_BROKER_URL"
          value = var.auth_broker_url
        }
        env {
          name  = "AUTH_BROKER_PUBLIC_KEY"
          value = var.auth_broker_public_key
        }
        env {
          name  = "CONTROL_ADMIN_EMAILS"
          value = var.control_admin_emails
        }
        env {
          name  = "GOOGLE_CLIENT_ID"
          value = var.google_client_id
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
      }
    }

    metadata {
      annotations = {
        "autoscaling.knative.dev/minScale" = var.min_instances
        "autoscaling.knative.dev/maxScale" = var.max_instances
      }
    }
  }

  traffic {
    percent         = 100
    latest_revision = true
  }
}

resource "google_cloud_run_service_iam_member" "public_access" {
  location = google_cloud_run_service.free_apm_control.location
  service  = google_cloud_run_service.free_apm_control.name
  role     = "roles/run.invoker"
  member   = "allUsers"
}

output "control_service_url" {
  value       = google_cloud_run_service.free_apm_control.status[0].url
  description = "Public HTTPS URL of the free-apm-control service"
}

output "control_service_account_email" {
  value       = google_service_account.control_sa.email
  description = "Service account running free-apm-control"
}

output "runtime_service_account_email" {
  value       = google_service_account.instance_runtime_sa.email
  description = "Shared minimal runtime service account attached to ephem-* and cust-* instances"
}
