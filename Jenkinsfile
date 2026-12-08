@Library('nabster-ci') _

def builtDockerShaTag = ''
def safeBranchSlug = (env.BRANCH_NAME ?: 'local')
    .toString()
    .toLowerCase()
    .replaceAll('[^a-z0-9]+', '-')
    .replaceAll('(^-|-$)', '')
    .take(20) ?: 'local'
def dbContainerName = "sentinel-ci-db-${safeBranchSlug}-${env.BUILD_NUMBER ?: '0'}".toString()
def ciDatabaseUrl = "postgresql://sentinel_ci:sentinel_ci@${dbContainerName}:5432/sentinel_test".toString()

pipeline {
    agent any

    options {
        timestamps()
        disableConcurrentBuilds()
    }

    environment {
        SENTINEL_CI_DB = "${dbContainerName}"
    }

    stages {
        stage('Notify start') {
            steps {
                notifyTelegram('started')
                sh 'git clean -ffdx'
            }
        }

        stage('Start test database') {
            steps {
                sh '''
                    docker rm -f "$SENTINEL_CI_DB" >/dev/null 2>&1 || true
                    docker network inspect sentinel-ci >/dev/null 2>&1 || docker network create sentinel-ci

                    docker run -d --rm \
                        --name "$SENTINEL_CI_DB" \
                        --network sentinel-ci \
                        -e POSTGRES_DB=sentinel_test \
                        -e POSTGRES_USER=sentinel_ci \
                        -e POSTGRES_PASSWORD=sentinel_ci \
                        postgres:16-alpine

                    for i in $(seq 1 30); do
                        if docker exec "$SENTINEL_CI_DB" pg_isready -h 127.0.0.1 -U sentinel_ci -d sentinel_test >/dev/null 2>&1; then
                            echo "PostgreSQL test database ($SENTINEL_CI_DB) is ready"
                            exit 0
                        fi
                        sleep 1
                    done

                    echo "PostgreSQL ($SENTINEL_CI_DB) did not become ready"
                    docker logs "$SENTINEL_CI_DB"
                    exit 1
                '''
            }
        }

        stage('CI, Unit Tests & Build') {
            agent {
                docker {
                    image 'node:26-bookworm-slim'
                    args '--network sentinel-ci'
                    reuseNode true
                }
            }

            environment {
                CI = 'true'
                DATABASE_URL = "${ciDatabaseUrl}"
                SESSION_SECRET = 'ci-session-secret-0123456789abcdef0123456789abcdef'
                AUTH_DEV_BYPASS = 'true'
            }

            stages {
                stage('Install') {
                    steps {
                        npmCi()
                    }
                }

                stage('Check') {
                    steps {
                        sh 'npm run check'
                    }
                }

                stage('Typecheck') {
                    steps {
                        sh 'npm run typecheck'
                    }
                }

                stage('Unit tests') {
                    steps {
                        sh 'npm test'
                    }
                }

                stage('Build') {
                    steps {
                        sh 'npm run build'
                    }
                }
            }
        }

        stage('End-to-end tests') {
            steps {
                runPlaywrightE2e(
                    dockerArgs: '--network sentinel-ci',
                    env: [
                        NODE_ENV: 'test',
                        DATABASE_URL: ciDatabaseUrl,
                        SESSION_SECRET: 'ci-session-secret-0123456789abcdef0123456789abcdef',
                        PROMETHEUS_METRICS_TOKEN: 'ci-metrics-token',
                        AUTH_DEV_BYPASS: 'true',
                    ],
                    command: '''
                        npm run db:migrate
                        npm run test:e2e
                    '''
                )
            }
        }

        stage('Docker build & push') {
            steps {
                script {
                    def dockerResult = dockerBuildAndPush(
                        imageName: 'sentinel',
                        target: 'prod',
                        cleanupLocalShaTag: false
                    )
                    if (dockerResult?.shaTag) {
                        builtDockerShaTag = dockerResult.shaTag.toString().trim()
                    }
                }
            }
        }

        stage('Security scan') {
            steps {
                script {
                    def scanOpts = [:]
                    if (builtDockerShaTag) {
                        scanOpts.trivyImage = builtDockerShaTag
                    }
                    securityScan(scanOpts)
                }
            }
        }
    }

    post {
        always {
            sh 'docker rm -f "$SENTINEL_CI_DB" >/dev/null 2>&1 || true'
            script {
                if (builtDockerShaTag) {
                    withEnv(["NABSTER_DOCKER_CLEANUP_TAG=${builtDockerShaTag}"]) {
                        sh 'docker rmi "${NABSTER_DOCKER_CLEANUP_TAG}" >/dev/null 2>&1 || true'
                    }
                }
            }
        }

        success {
            notifyTelegram('success')
        }

        failure {
            notifyTelegram('failed')
        }
    }
}
