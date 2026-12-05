// LibroLoop pipeline. Used by the multibranch job "app3-biblioteca": branch `test` -> test env, branch `prod` -> prod env.
pipeline {
    agent any

    options {
        timestamps()
        disableConcurrentBuilds()
        buildDiscarder(logRotator(numToKeepStr: '10'))
    }

    environment {
        APP_DIR    = 'app3-biblioteca'
        APP_PREFIX = 'app3'
        DEPLOY_ENV = "${env.BRANCH_NAME == 'prod' ? 'prod' : 'test'}"
        ENV_CRED   = "app3-${env.BRANCH_NAME == 'prod' ? 'prod' : 'test'}-env"
    }

    stages {
        // The repo is a monorepo: skip when this app was not touched since the last green build.
        stage('Detect changes') {
            steps {
                script {
                    env.CHANGED = 'true'
                    if (env.GIT_PREVIOUS_SUCCESSFUL_COMMIT) {
                        def rc = sh(returnStatus: true,
                            script: "git diff --quiet ${env.GIT_PREVIOUS_SUCCESSFUL_COMMIT} HEAD -- ${APP_DIR}")
                        env.CHANGED = (rc == 0) ? 'false' : 'true'
                    }
                    echo "App ${APP_DIR} changed: ${env.CHANGED}"
                }
            }
        }

        stage('Unit tests') {
            when { expression { env.CHANGED == 'true' } }
            steps {
                sh '''
                    docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp \
                        -v "$PWD/${APP_DIR}/backend":/app -w /app node:20-alpine \
                        sh -c "npm install --no-audit --no-fund && npm test"
                '''
            }
        }

        stage('Build images') {
            when { expression { env.CHANGED == 'true' } }
            steps {
                withCredentials([file(credentialsId: env.ENV_CRED, variable: 'ENV_FILE')]) {
                    dir(env.APP_DIR) {
                        sh 'docker compose -p ${APP_PREFIX}-${DEPLOY_ENV} --env-file "$ENV_FILE" build'
                    }
                }
            }
        }

        stage('Deploy') {
            when { expression { env.CHANGED == 'true' } }
            steps {
                withCredentials([file(credentialsId: env.ENV_CRED, variable: 'ENV_FILE')]) {
                    dir(env.APP_DIR) {
                        sh 'docker compose -p ${APP_PREFIX}-${DEPLOY_ENV} --env-file "$ENV_FILE" up -d --remove-orphans'
                    }
                }
            }
        }

        stage('Smoke test') {
            when { expression { env.CHANGED == 'true' } }
            steps {
                sh '''
                    for i in $(seq 1 20); do
                        if docker run --rm --network ${APP_PREFIX}_${DEPLOY_ENV}_net curlimages/curl:8.10.1 \
                            -fsS http://${APP_PREFIX}-${DEPLOY_ENV}-api:3000/health; then
                            echo; echo "API healthy"; exit 0
                        fi
                        sleep 3
                    done
                    echo "API did not become healthy"; exit 1
                '''
            }
        }
    }

    post {
        success { echo "Deployed ${APP_DIR} to ${DEPLOY_ENV}" }
        failure { echo "Pipeline failed for ${APP_DIR} (${DEPLOY_ENV})" }
        always  { sh 'docker image prune -f || true' }
    }
}
