# 이펙트 스프라이트 시트

`tools/pixelfx`에서 `node tools/render.mjs <id> --sheet --out <폴더>`로 내보낸 것이다. 원본 id:

impacts/hit-spark, impacts/blunt-hit, impacts/crit-hit, spawn/poof, sky-chaser/blast-bloom, lightning/zap-hit, pickups/collect-burst, explosions/firework-burst, holy/heal-aoe

`manifest.json`에 프레임 크기, 열 수, 프레임 수, fps, 기준점(pivot)이 있다. 프레임은 왼쪽 위부터 가로로 이어진다.

0.7에서 추가: ice/frost-nova, explosions/small-explosion, explosions/dirt-explosion, projectiles/muzzle-shotgun, shadow/dark-explosion, spawn/spawn-portal, ui/exclamation, ui/confetti
