#!/usr/bin/env bash
# Prepares the EC2 (Amazon Linux 2023, Jenkins already installed). Run as ec2-user with the repo in /opt/integrador.
# Expects, provisioned out-of-band over SSH with mode 600:
#   /etc/jenkins/secrets.env      INTEGRADOR_ADMIN_PASSWORD, GITHUB_USER, GITHUB_TOKEN, GITHUB_OWNER, GITHUB_REPO, PUBLIC_URL
#   /var/lib/jenkins/creds/*.env  one env file per app/environment (become "Secret file" credentials)
#   /opt/integrador/infra/.env    MySQL passwords for the shared stack
set -euo pipefail
REPO=/opt/integrador
J=/var/lib/jenkins

echo "== docker + compose plugin =="
sudo systemctl enable --now docker
sudo mkdir -p /usr/local/lib/docker/cli-plugins
if [ ! -x /usr/local/lib/docker/cli-plugins/docker-compose ]; then
  sudo curl -fsSL -o /usr/local/lib/docker/cli-plugins/docker-compose \
    https://github.com/docker/compose/releases/latest/download/docker-compose-linux-x86_64
  sudo chmod +x /usr/local/lib/docker/cli-plugins/docker-compose
fi
sudo usermod -aG docker jenkins
sudo usermod -aG docker "$USER"

echo "== swap (4 GB RAM box running Jenkins + MySQL + 6 apps) =="
if [ ! -f /swapfile ]; then
  sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile >/dev/null && sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

echo "== shared stack: MySQL + isolated networks =="
cd "$REPO/infra"
docker compose up -d mysql
docker compose up --no-start proxy certbot

echo "== Jenkins init scripts =="
sudo install -d -o jenkins -g jenkins "$J/init.groovy.d"
sudo install -m 644 -o jenkins -g jenkins "$REPO"/infra/jenkins/init.groovy.d/*.groovy "$J/init.groovy.d/"
sudo chown -R jenkins:jenkins "$J/creds"
sudo chmod 700 "$J/creds"; sudo sh -c "chmod 600 $J/creds/*.env /etc/jenkins/secrets.env"

sudo mkdir -p /etc/systemd/system/jenkins.service.d
sudo tee /etc/systemd/system/jenkins.service.d/override.conf >/dev/null <<'EOF'
[Service]
EnvironmentFile=/etc/jenkins/secrets.env
EOF
sudo systemctl daemon-reload
sudo systemctl restart jenkins
echo "Jenkins restarting on :8080"
