#!/bin/bash
# One MySQL 8 instance, six isolated databases: app{1,2,3}_{prod,test}.
# Each database has its own user/password and that user can only touch its own database.
set -euo pipefail

for n in 1 2 3; do
  for env in prod test; do
    name="app${n}_${env}"
    var="APP${n}_$(echo "$env" | tr '[:lower:]' '[:upper:]')_DB_PASSWORD"
    pass="${!var}"
    mysql -uroot -p"${MYSQL_ROOT_PASSWORD}" <<SQL
CREATE DATABASE IF NOT EXISTS \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS '${name}'@'%' IDENTIFIED BY '${pass}';
GRANT ALL PRIVILEGES ON \`${name}\`.* TO '${name}'@'%';
FLUSH PRIVILEGES;
SQL
    echo "[init] database and user ${name} ready"
  done
done
