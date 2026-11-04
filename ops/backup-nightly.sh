#!/usr/bin/env bash
# Sao lưu tự động hằng đêm cho web tổng (meridian) và web con Sunshine trên VPS.
#
#   CSDL:     pg_dump nén gzip, giữ KEEP_DAYS ngày gần nhất          → $DEST/db/
#   Tệp tải lên: bản sao dồn (rsync, KHÔNG --delete — file bị xóa nhầm ở nguồn vẫn còn ở đây) → $DEST/uploads/<site>/
#
# Cài đặt (đã làm 04/11/2026):
#   install -m 700 ops/backup-nightly.sh /root/backups/bin/backup-nightly.sh
#   crontab: 30 2 * * * /root/backups/bin/backup-nightly.sh >> /root/backups/auto/backup.log 2>&1
#
# Chạy tay:  /root/backups/bin/backup-nightly.sh            (đầy đủ)
#            /root/backups/bin/backup-nightly.sh --db-only  (chỉ CSDL)
#
# LƯU Ý: bản sao vẫn nằm trên cùng máy chủ — bảo vệ khỏi xóa nhầm / lỗi dữ liệu, KHÔNG bảo vệ khi hỏng ổ đĩa
# hoặc mất máy chủ. Nên chép định kỳ $DEST ra nơi khác (máy khác, dịch vụ lưu trữ).
set -euo pipefail

DEST=${DEST:-/root/backups/auto}
KEEP_DAYS=${KEEP_DAYS:-14}
TS=$(date +%Y%m%d-%H%M)
DB_ONLY=false
[[ "${1:-}" == "--db-only" ]] && DB_ONLY=true

log() { echo "$(date '+%F %T') $*"; }

mkdir -p "$DEST/db" "$DEST/uploads"

dump_db() { # container user database tên-file
  local out="$DEST/db/$4-$TS.sql.gz"
  docker exec "$1" pg_dump -U "$2" "$3" | gzip > "$out.part"
  gzip -t "$out.part"
  mv "$out.part" "$out"
  log "CSDL $4: $(du -h "$out" | cut -f1) → $out"
}

dump_db meridian-postgres meridian meridian meridian
dump_db sunshine-postgres sunshine sunshine sunshine

if ! $DB_ONLY; then
  for site in meridian sunshine; do
    src=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/app/uploads"}}{{.Source}}{{end}}{{end}}' "$site-backend")
    if [[ -n "$src" && -d "$src" ]]; then
      mkdir -p "$DEST/uploads/$site"
      rsync -a "$src/" "$DEST/uploads/$site/"
      log "Tệp tải lên $site: $(du -sh "$DEST/uploads/$site" | cut -f1)"
    else
      log "CẢNH BÁO: không tìm thấy thư mục tải lên của $site-backend"
    fi
  done
fi

find "$DEST/db" -name '*.sql.gz' -mtime +"$KEEP_DAYS" -print -delete | sed "s/^/$(date '+%F %T') xóa bản cũ: /"
find "$DEST/db" -name '*.part' -mmin +120 -delete
log "Xong. Ổ đĩa: $(df -h / | awk 'NR==2{print $4" trống / "$2}')"
