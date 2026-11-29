// All battle values are data driven; inventory icon indices map to five 4×4 atlases.
export const VERSION=2;
const item=(id,name,kind,tag,w,h,icon,price,rarity,short,desc,extra={})=>({id,name,kind,tag,w,h,icon,price,rarity,short,desc,color:kind==='weapon'?'jade':kind==='art'?'blue':kind==='inner'?'purple':kind==='consumable'?'red':'sand',...extra});
export const ITEMS={
 sword:item('sword','청강검','weapon','sword',1,3,0,24,1,'검 · 안정적인 연격','2.1초마다 8 피해. 검 비급을 맞대면 검술이 발동한다.',{damage:8,interval:2.1,fx:'sword'}),
 darts:item('darts','비도갑','weapon','dart',2,2,1,24,1,'암기 · 세 발의 비도','2.7초마다 3 피해의 비도를 세 발 던진다. 적중 효과를 자주 쌓는다.',{damage:3,hits:3,interval:2.7,fx:'dart'}),
 swordbook:item('swordbook','유운검법','art','sword',2,1,2,22,1,'내공 3 · 검격 3회','검에 인접해야 활성화. 6 피해의 검격을 세 번 가한다. 재사용 5초.',{damage:6,hits:3,cost:3,cooldown:5,fx:'flowing-sword'}),
 dartbook:item('dartbook','낙성비도','art','dart',2,1,3,22,1,'내공 3 · 비도 5발','암기에 인접해야 활성화. 4 피해의 비도 다섯 발을 흩뿌린다. 재사용 6초.',{damage:4,hits:5,cost:3,cooldown:6,fx:'falling-stars'}),
 stone:item('stone','숫돌','support','any',2,1,4,16,1,'인접 무기 피해 +25%','맞닿은 모든 무기의 기본 공격과 그 무기에 연결된 무공 피해가 숫돌 한 개당 25% 증가한다. 숫돌 2개는 +50%, 3개는 +75%. 숫돌 한 개에서 여러 연결 경로로 이어진 효과는 대상마다 한 번 계산한다.',{target:'weapon',bonuses:{damage:.25}}),
 poison:item('poison','독낭','support','any',1,1,5,18,1,'인접 무기에 중독 +1','맞닿은 모든 무기의 기본 공격 적중마다 독낭 한 개당 중독 1중첩을 추가한다. 독낭 2개는 적중마다 +2중첩, 3개는 +3중첩. 무공에는 이 추가 중독이 적용되지 않는다.',{target:'weapon',bonuses:{poison:1}}),
 medicine:item('medicine','금창약','consumable','any',1,1,6,10,1,'체력 45% 이하 · 35 회복','체력이 45% 이하가 되면 한 번 사용해 체력을 35 회복한다.',{trigger:'lowhp',threshold:.45,heal:35}),
 armor:item('armor','철호심경','support','any',2,2,7,20,1,'보따리 · 방어력 2 · 방어막 26','보따리에 넣으면 방어력 2와 전투 시작 방어막 26을 얻는다. 방어력은 직접 적중 피해를 줄이며, 인접 조건은 없다.',{global:true,target:'any',bonuses:{armor:2,shield:26}}),
 moonblade:item('moonblade','월영검','weapon','sword',1,3,8,46,2,'검 · 빠른 치명타','1.7초마다 7 피해. 치명타 확률 +15%. 경쾌한 검격과 연속 초식에 어울린다.',{damage:7,interval:1.7,crit:.15,fx:'moon-thrust'}),
 saber:item('saber','패왕도','weapon','saber',2,3,9,26,1,'도 · 묵직한 일격','3.1초마다 17 피해. 적 방어력 1을 무시한다. 도 비급을 맞대면 도법이 발동한다.',{damage:17,interval:3.1,pierce:1,fx:'saber'}),
 bloodsaber:item('bloodsaber','혈조도','weapon','saber',2,3,10,48,2,'도 · 출혈을 남기는 칼','2.8초마다 14 피해와 출혈 2중첩. 기본 공격으로 준 피해의 5%를 체력으로 회복한다.',{damage:14,interval:2.8,bleed:2,lifesteal:.05,fx:'blood-river'}),
 spear:item('spear','백랍창','weapon','spear',1,4,11,25,1,'창 · 방어 관통','2.8초마다 15 피해. 적 방어력 2를 무시한다. 창 비급과 연결해 연속 찌르기를 펼친다.',{damage:15,interval:2.8,pierce:2,fx:'spear'}),
 dragonlance:item('dragonlance','용린창','weapon','spear',1,4,12,48,2,'창 · 철갑을 꿰는 용린','3초마다 19 피해. 적 방어력 4를 무시한다. 장갑이 단단한 적에게 강하다.',{damage:19,interval:3,pierce:4,fx:'armor-break'}),
 needles:item('needles','폭우침갑','weapon','dart',2,2,13,46,2,'암기 · 다섯 발의 독침','3초마다 2 피해의 침 다섯 발. 적중마다 중독 1중첩을 쌓는다.',{damage:2,hits:5,interval:3,poison:1,fx:'venom-rain'}),
 gauntlet:item('gauntlet','철권갑','weapon','fist',2,2,14,24,1,'권 · 빠르고 단단한 주먹','1.7초마다 8 피해. 권법 비급을 맞대면 권과 장의 초식을 쓴다.',{damage:8,interval:1.7,fx:'palm'}),
 jadeglove:item('jadeglove','청옥수','weapon','fist',2,2,15,46,2,'권 · 기혈을 돌리는 장법','1.8초마다 9 피해. 기본 공격으로 준 피해의 10%를 체력으로 회복한다.',{damage:9,interval:1.8,lifesteal:.1,fx:'serene-palm'}),
 swordpierce:item('swordpierce','일선관월','art','sword',3,1,16,32,2,'내공 4 · 관통 일격','검에 인접. 36 피해를 주며 방어력 5를 무시한다. 적 체력 35% 이하이면 피해 1.5배. 재사용 7초.',{damage:36,cost:4,cooldown:7,pierce:5,execute:1.5,fx:'moon-thrust'}),
 swordguard:item('swordguard','매화호신','art','sword',2,2,17,34,2,'내공 3 · 검격과 보호','검에 인접. 8 피해의 검격 두 번과 방어막 15를 얻는다. 재사용 7초.',{damage:8,hits:2,cost:3,cooldown:7,shield:15,fx:'plum-guard'}),
 saberbook:item('saberbook','벽력도법','art','saber',2,1,18,22,1,'내공 3 · 낙뢰 같은 참격','도에 인접. 27 피해를 주고 적의 행동을 0.6초 늦춘다. 재사용 6초.',{damage:27,cost:3,cooldown:6,stun:.6,fx:'thunder-cleave'}),
 saberbleed:item('saberbleed','혈하삼첩','art','saber',2,2,19,34,2,'내공 4 · 출혈 연속 베기','도에 인접. 8 피해를 세 번 가하고 적중마다 출혈 1중첩. 재사용 7초.',{damage:8,hits:3,cost:4,cooldown:7,bleed:1,fx:'blood-river'}),
 saberexecute:item('saberexecute','단악일도','art','saber',3,1,20,42,3,'내공 5 · 마무리 일도','도에 인접. 42 피해, 방어력 3 무시. 적 체력 35% 이하이면 피해 2배. 재사용 9초.',{damage:42,cost:5,cooldown:9,pierce:3,execute:2,fx:'execution'}),
 spearbook:item('spearbook','유성창법','art','spear',2,1,21,22,1,'내공 3 · 유성 네 줄기','창에 인접. 7 피해의 찌르기 네 번. 방어력 2를 무시한다. 재사용 6초.',{damage:7,hits:4,cost:3,cooldown:6,pierce:2,fx:'meteor-spear'}),
 spearpierce:item('spearpierce','파갑관천','art','spear',3,1,22,34,2,'내공 4 · 갑옷을 가르는 창','창에 인접. 38 피해, 방어력 8 무시. 재사용 7초.',{damage:38,cost:4,cooldown:7,pierce:8,fx:'armor-break'}),
 spearstorm:item('spearstorm','회룡십팔식','art','spear',2,2,23,42,3,'내공 5 · 회전하는 창풍','창에 인접. 7 피해의 회전 찌르기 다섯 번과 방어막 10. 재사용 8초.',{damage:7,hits:5,cost:5,cooldown:8,shield:10,fx:'dragon-coil'}),
 dartpoison:item('dartpoison','만독귀침','art','dart',2,2,24,34,2,'내공 4 · 여섯 줄기 독침','암기에 인접. 3 피해의 침 여섯 발. 적중마다 중독 2중첩. 재사용 8초.',{damage:3,hits:6,cost:4,cooldown:8,poison:2,fx:'venom-rain'}),
 dartstun:item('dartstun','봉혈수','art','dart',1,3,25,32,2,'내공 3 · 혈도를 봉하는 침','암기에 인접. 9 피해의 침 두 발을 쏘고 적의 행동을 1.5초 늦춘다. 재사용 8초.',{damage:9,hits:2,cost:3,cooldown:8,stun:1.5,fx:'sealed-meridians'}),
 fistbook:item('fistbook','쇄석권법','art','fist',2,1,26,22,1,'내공 3 · 바위를 깨는 삼연권','권갑에 인접. 7 피해의 주먹 세 번. 방어력 1을 무시한다. 재사용 5.5초.',{damage:7,hits:3,cost:3,cooldown:5.5,pierce:1,fx:'stone-fist'}),
 fistheal:item('fistheal','청심장법','art','fist',2,2,27,34,2,'내공 4 · 타격과 기혈 회복','권갑에 인접. 18 피해와 체력 15 회복. 재사용 8초.',{damage:18,cost:4,cooldown:8,heal:15,fx:'serene-palm'}),
 fistshock:item('fistshock','진산붕','art','fist',3,1,28,42,3,'내공 5 · 산을 울리는 충격','권갑에 인접. 40 피해, 방어력 3 무시. 적의 행동을 1초 늦춘다. 재사용 9초.',{damage:40,cost:5,cooldown:9,pierce:3,stun:1,fx:'mountain-collapse'}),
 cloudstep:item('cloudstep','운영보','art','any',1,2,29,28,1,'내공 2 · 몸을 흘리는 보법','어느 무기든 인접. 5 피해를 주고 방어막 14를 얻으며 적의 행동을 0.5초 늦춘다. 재사용 7초.',{damage:5,cost:2,cooldown:7,shield:14,stun:.5,fx:'cloud-step'}),
 ironpalm:item('ironpalm','금강호체','art','any',2,2,30,36,2,'내공 4 · 금강 방어막','어느 무기든 인접. 8 피해를 주고 방어막 30을 얻는다. 재사용 9초.',{damage:8,cost:4,cooldown:9,shield:30,fx:'vajra-shield'}),
 phoenix:item('phoenix','열양기공','art','any',2,2,31,42,3,'내공 5 · 불꽃 같은 기공','어느 무기든 인접. 25 피해와 화상 4중첩을 가한다. 재사용 8초.',{damage:25,cost:5,cooldown:8,burn:4,fx:'solar-flare'}),
 innerbalanced:item('innerbalanced','청하심법','inner','any',2,2,32,32,1,'내공 회복 +0.5 · 무공 +10%','보따리에 넣은 모든 심법의 효과가 합산된다. 초당 내공 회복 +0.5, 무공 피해 +10%. 보따리에 넣으면 발동한다.',{global:true,bonuses:{energyRegen:.5,artPower:.1}}),
 innerpoison:item('innerpoison','오독심경','inner','any',2,2,33,38,2,'중독 피해 +60% · 적중 중독 +1','다른 심법과 함께 운용할 수 있다. 중독 피해 +60%, 기본 공격 적중마다 중독 1중첩을 추가한다.',{global:true,bonuses:{poisonPower:.6,poison:1}}),
 innerblood:item('innerblood','혈류진경','inner','any',2,2,34,38,2,'피해 흡수 10% · 출혈 +1','다른 심법과 함께 운용할 수 있다. 기본 공격과 무공으로 준 피해의 10%를 체력으로 회복하고 기본 공격 적중 시 출혈 1중첩을 추가한다.',{global:true,bonuses:{lifesteal:.1,bleed:1}}),
 inneriron:item('inneriron','철벽호흡','inner','any',2,2,35,36,2,'방어력 1 · 방어막 40 · 반격 3','다른 심법과 함께 운용할 수 있다. 방어력 +1, 전투 시작 방어막 +40. 적이 공격하면 반격 피해 3을 준다.',{global:true,bonuses:{armor:1,shield:40,thorns:3}}),
 innerwind:item('innerwind','유풍신공','inner','any',2,2,36,38,2,'공격 속도 +25% · 회피 +8%','다른 심법과 함께 운용할 수 있다. 기본 공격 속도 +25%, 적 공격 회피 확률 +8%.', {global:true,bonuses:{speed:.25,dodge:.08}}),
 inneryang:item('inneryang','태양심결','inner','any',2,2,37,42,3,'무공 피해 +35% · 최대 내공 +3','다른 심법과 함께 운용할 수 있다. 무공 피해 +35%, 최대 내공 +3, 초당 내공 회복 +0.3.',{global:true,bonuses:{artPower:.35,maxEnergy:3,energyRegen:.3}}),
 silkwrap:item('silkwrap','비단검대','support','any',1,2,38,18,1,'인접 무기 공격 속도 +18%','맞닿은 모든 무기의 기본 공격 속도가 각각 18% 증가한다.',{target:'weapon',bonuses:{speed:.18}}),
 tassel:item('tassel','창미술','support','any',1,2,39,18,1,'인접 무기 관통 +2','맞닿은 모든 무기의 기본 공격과 그 무기에 연결된 무공이 적 방어력 2를 더 무시한다.',{target:'weapon',bonuses:{pierce:2}}),
 redthread:item('redthread','혈옥매듭','support','any',1,1,40,22,2,'인접 무기에 출혈 +1','맞닿은 모든 무기의 기본 공격 적중마다 출혈 1중첩을 추가한다.',{target:'weapon',bonuses:{bleed:1}}),
 tigerseal:item('tigerseal','백호패','support','any',1,2,41,26,2,'인접 무기 치명타 +15%','맞닿은 모든 무기와 그 무기에 연결된 무공의 치명타 확률 +15%, 치명타 배율 +0.25.',{target:'weapon',bonuses:{crit:.15,critDamage:.25}}),
 prayerbeads:item('prayerbeads','묵향염주','support','any',2,1,42,22,1,'인접 무공 피해 +20%','맞닿은 모든 활성 무공의 피해가 각각 20% 증가한다. 닿지 않은 무공에는 적용되지 않는다.',{target:'art',bonuses:{artPower:.2}}),
 jinglingbell:item('jinglingbell','청동풍령','support','any',1,2,43,24,2,'인접 무공 재사용 15% 단축','맞닿은 모든 활성 무공의 재사용 대기시간을 각각 15% 줄인다. 닿지 않은 무공에는 적용되지 않는다.',{target:'art',bonuses:{cooldown:.15}}),
 dragonteeth:item('dragonteeth','용아편','support','any',1,2,44,28,2,'인접 무기 피해 흡수 +6%','맞닿은 모든 무기와 그 무기에 연결된 무공으로 준 피해의 6%를 체력으로 회복한다.',{target:'weapon',bonuses:{lifesteal:.06}}),
 herbcase:item('herbcase','약초함','support','any',2,2,45,24,1,'보따리 · 회복 효과 +35%','보따리에 넣으면 약품과 무공의 체력 회복 효과가 35% 증가한다.',{global:true,target:'any',bonuses:{healPower:.35}}),
 ironspikes:item('ironspikes','역린갑편','support','any',2,1,46,24,2,'보따리 · 반격 3 · 방어막 10','보따리에 넣으면 방어막 10을 얻고 적 공격마다 반격 피해 3을 준다.',{global:true,target:'any',bonuses:{thorns:3,shield:10}}),
 bambooamulet:item('bambooamulet','죽엽부','support','any',1,2,47,22,1,'보따리 · 회피 +10%','보따리에 넣으면 적의 공격을 피할 확률이 10% 증가한다.',{global:true,target:'any',bonuses:{dodge:.1}}),
 inkstone:item('inkstone','현묵연','support','any',2,1,48,24,2,'인접 무공 하나당 내공 회복 +0.4','맞닿은 활성 무공 하나당 초당 내공 회복이 0.4 증가한다. 무공 3개에 닿으면 +1.2. 현묵연을 여러 개 놓으면 각각 합산한다. 현묵연 한 개가 한 무공과 여러 면으로 닿은 경우에는 한 번 계산한다.',{target:'art',bonuses:{energyRegen:.4}}),
 jadependant:item('jadependant','통맥옥','support','any',1,2,49,24,2,'보따리 · 최대 내공 +2 · 회복 +0.2','보따리에 넣으면 최대 내공 +2, 초당 내공 회복 +0.2.',{global:true,target:'any',bonuses:{maxEnergy:2,energyRegen:.2}}),
 oilflask:item('oilflask','화유병','support','any',1,2,50,26,2,'인접 무기에 화상 +1','맞닿은 모든 무기의 기본 공격 적중마다 화상 1중첩을 추가한다.',{target:'weapon',bonuses:{burn:1}}),
 ginseng:item('ginseng','백년삼','consumable','any',1,2,51,22,2,'체력 35% 이하 · 65 회복','체력이 35% 이하가 되면 한 번 사용해 체력을 65 회복한다.',{trigger:'lowhp',threshold:.35,heal:65}),
 antidote:item('antidote','청독산','consumable','any',1,1,52,12,1,'중독 시 · 해독과 18 회복','자신이 중독되면 한 번 사용해 중독을 제거하고 체력을 18 회복한다.',{trigger:'poisoned',heal:18,cleanse:true}),
 barrierpill:item('barrierpill','철기환','consumable','any',1,1,53,14,1,'전투 시작 · 방어막 35','전투가 시작되면 한 번 사용해 방어막 35를 얻는다.',{trigger:'start',shield:35}),
 qiwater:item('qiwater','운기수','consumable','any',1,1,54,14,1,'내공 부족 시 · 내공 5','전투 시작 2초 이후, 내공이 1 이하일 때 한 번 사용해 내공 5를 회복한다.',{trigger:'lowenergy',threshold:1,energy:5}),
 explosive:item('explosive','벽력탄','consumable','any',1,1,55,18,2,'전투 시작 · 폭발 피해 36','전투가 시작되면 한 번 던져 적에게 36 피해를 준다.',{trigger:'start',damage:36,fx:'thunder-cleave'}),
 toxicbottle:item('toxicbottle','독무병','consumable','any',1,1,56,18,2,'전투 시작 · 중독 8중첩','전투가 시작되면 한 번 던져 8 피해와 중독 8중첩을 가한다.',{trigger:'start',damage:8,poison:8,fx:'venom-rain'}),
 bloodpill:item('bloodpill','혈기단','consumable','any',1,1,57,18,2,'체력 50% 이하 · 회복과 내공','체력이 50% 이하가 되면 체력 25와 내공 4를 회복한다. 한 번 사용.',{trigger:'lowhp',threshold:.5,heal:25,energy:4}),
 revitalizer:item('revitalizer','회생고','consumable','any',1,2,58,26,3,'체력 25% 이하 · 80 회복','체력이 25% 이하가 되면 체력을 80 회복하고 중독을 제거한다. 치명상을 대신 막아 주지는 않는다.',{trigger:'lowhp',threshold:.25,heal:80,cleanse:true}),
 plumwine:item('plumwine','매화주','consumable','any',1,2,59,18,2,'전투 시작 · 내공 4 · 방어막 12','전투가 시작되면 한 번 마셔 내공 4와 방어막 12를 얻는다.',{trigger:'start',energy:4,shield:12}),
 commandtoken:item('commandtoken','적운 군령패','support','any',1,1,60,0,2,'보따리 · 3타마다 무기 강공 ×1.5','보따리에 넣으면 보유자의 무기 공격 중 세 번째마다 강공이 나가 피해가 1.5배가 된다. 강공 직전에는 강공 준비 알림이 뜬다. 인접 조건은 없다.',{global:true,target:'any',enemyOnly:true,heavyEvery:3,heavyMultiplier:1.5}),
 executionwrit:item('executionwrit','처형령','support','any',1,1,61,0,2,'보따리 · 기혈 35% 이하 대상 피해 ×1.4','보따리에 넣으면 기혈이 35% 이하인 상대에게 가하는 무기 공격과 무공의 피해가 1.4배가 된다. 무공 자체의 마무리 배율과 곱해진다. 인접 조건은 없다.',{global:true,target:'any',enemyOnly:true,executeThreshold:.35,executeMultiplier:1.4}),
 qidrainseal:item('qidrainseal','흡공부','support','any',1,1,62,0,2,'보따리 · 무공 적중 시 상대 내공 −1.5','보따리에 넣으면 보유자의 무공이 적중할 때마다 상대 내공을 1.5 소모시킨다. 인접 조건은 없다.',{global:true,target:'any',enemyOnly:true,qiDrain:1.5}),
 sealedmanual:item('sealedmanual','적운비전(봉인)','support','any',2,2,63,0,3,'보따리 · 기혈 50% 이하 시 각성','평소에는 효과가 없으나, 보유자의 기혈이 50% 이하가 되는 순간 한 번 깨어나 전투가 끝날 때까지 공격 속도 +20%, 피해 +10%를 얻고 내공을 가득 채운다. 인접 조건은 없다.',{global:true,target:'any',enemyOnly:true,awakenThreshold:.5,awakenBonuses:{speed:.2,damage:.1},awakenFullEnergy:true}),
 rustyblade:item('rustyblade','녹슨 검','support','any',1,2,0,4,1,'보따리 · 3승 후 계열 2등급 무기','전투 효과는 없다. 보따리에 넣은 채 전투에서 3번 이기면 내 계열의 2등급 무기로 바뀐다.',{global:true,target:'any',bonuses:{},eventOnly:true,iconMuted:true,evolveWins:3,evolveByKit:{sword:'moonblade',saber:'bloodsaber',spear:'dragonlance',dart:'needles',fist:'jadeglove'}}),
 meteorblade:item('meteorblade','유성쾌검','weapon','sword',1,3,64,42,2,'검 · 합일 · 바람 같은 쾌검','1.6초마다 9 피해. 빠른 검격으로 틈을 파고든다. 청강검과 비단검대의 합일.',{damage:9,interval:1.6,fx:'sword',fused:true}),
 demonsaber:item('demonsaber','참마도','weapon','saber',2,3,65,42,2,'도 · 합일 · 벼려 낸 강도','3초마다 23 피해. 적 방어력 2를 무시한다. 패왕도와 숫돌의 합일.',{damage:23,interval:3,pierce:2,fx:'saber',fused:true}),
 armybreaker:item('armybreaker','파군창','weapon','spear',1,4,66,43,2,'창 · 합일 · 진형을 꿰는 창','2.7초마다 17 피해. 적 방어력 5를 무시한다. 백랍창과 창미술의 합일.',{damage:17,interval:2.7,pierce:5,fx:'spear',fused:true}),
 venomdarts:item('venomdarts','천독비도','weapon','dart',2,2,67,42,2,'암기 · 합일 · 네 발의 독비도','2.6초마다 3 피해의 비도를 네 발 던진다. 적중마다 중독 1중첩을 쌓는다. 비도갑과 독낭의 합일.',{damage:3,hits:4,interval:2.6,poison:1,fx:'dart',fused:true}),
 springfist:item('springfist','회춘권갑','weapon','fist',2,2,68,48,2,'권 · 합일 · 기혈을 되살리는 권','1.7초마다 10 피해. 기본 공격으로 준 피해의 12%를 체력으로 회복한다. 철권갑과 약초함의 합일.',{damage:10,interval:1.7,lifesteal:.12,fx:'palm',fused:true}),
 moonflash:item('moonflash','월광쾌검','weapon','sword',1,3,69,72,3,'검 · 합일 · 달빛 치명타','1.6초마다 9 피해. 치명타 확률 +35%. 월영검과 백호패의 합일.',{damage:9,interval:1.6,crit:.35,fx:'moon-thrust',fused:true}),
 bloodfiend:item('bloodfiend','혈마도','weapon','saber',2,3,70,70,3,'도 · 합일 · 깊은 출혈과 흡기','2.7초마다 16 피해와 출혈 4중첩. 기본 공격으로 준 피해의 8%를 체력으로 회복한다. 혈조도와 혈옥매듭의 합일.',{damage:16,interval:2.7,bleed:4,lifesteal:.08,fx:'blood-river',fused:true}),
 risingdragon:item('risingdragon','승룡창','weapon','spear',1,4,71,64,3,'창 · 합일 · 철갑을 뚫는 승룡','2.9초마다 25 피해. 적 방어력 6을 무시한다. 용린창과 숫돌의 합일.',{damage:25,interval:2.9,pierce:6,fx:'armor-break',fused:true}),
 firerain:item('firerain','화우침갑','weapon','dart',2,2,72,72,3,'암기 · 합일 · 독과 불의 침우','2.8초마다 2 피해의 침 다섯 발. 적중마다 중독 1중첩과 화상 1중첩을 쌓는다. 폭우침갑과 화유병의 합일.',{damage:2,hits:5,interval:2.8,poison:1,burn:1,fx:'venom-rain',fused:true}),
 jadehand:item('jadehand','벽옥신수','weapon','fist',2,2,73,74,3,'권 · 합일 · 기혈을 빨아들이는 신수','1.7초마다 11 피해. 기본 공격으로 준 피해의 20%를 체력으로 회복한다. 청옥수와 용아편의 합일.',{damage:11,interval:1.7,lifesteal:.2,fx:'serene-palm',fused:true})
};
// Footprints are an assembly language, not rarity decoration. Keep each item's
// occupied-cell budget while giving related gear complementary edges and slots.
// Swords use rails/collars; sabers pair elbows; spears share long lanes;
// darts expose small status sockets; fists nest inside defensive frames.
// No orientation, named recipe, or matching outline grants a hidden set bonus.
const ITEM_FOOTPRINTS={
 darts:{shape:['111','010'],shapeName:'양쪽 홈'},
 moonblade:{shape:['01','01','11'],shapeName:'갈고리'},
 saber:{shape:['10','10','11'],shapeName:'긴 ㄴ자'},
 bloodsaber:{shape:['100','111'],shapeName:'긴 ㄴ자'},
 dragonlance:{shape:['11','10','10','11'],shapeName:'긴 받침'},
 needles:{shape:['101','111'],shapeName:'ㄷ자'},
 gauntlet:{shape:['11','10'],shapeName:'모서리'},
 jadeglove:{w:2,h:2,shapeName:'정방형'},
 swordguard:{shape:['10','10','11'],shapeName:'검날 받침'},
 saberbleed:{shape:['11','01','01'],shapeName:'맞물림 모서리'},
 saberexecute:{w:4,h:1,shapeName:'장형'},
 spearpierce:{w:1,h:4,shapeName:'장형'},
 spearstorm:{shape:['10','10','10','11'],shapeName:'긴 옆날'},
 dartpoison:{shape:['111','101'],shapeName:'ㄷ자'},
 dartstun:{shape:['100','111'],shapeName:'긴 ㄴ자'},
 fistheal:{shape:['01','11'],shapeName:'맞물림 모서리'},
 fistshock:{shape:['001','011','111'],shapeName:'계단 받침'},
 ironpalm:{shape:['1001','1001','1111'],shapeName:'큰 감쌈'},
 phoenix:{shape:['111','100','100'],shapeName:'기공 모서리'},
 innerbalanced:{w:2,h:3,shapeName:'넓은 직사각형'},
 innerpoison:{shape:['111','101'],shapeName:'ㄷ자'},
 innerblood:{shape:['11','01','01'],shapeName:'맞물림 모서리'},
 inneriron:{shape:['1111','1001'],shapeName:'가로 받침'},
 innerwind:{shape:['01','11'],shapeName:'모서리'},
 inneryang:{shape:['111','101'],shapeName:'ㄷ자'},
 tigerseal:{shape:['10','11'],shapeName:'모서리'},
 jinglingbell:{shape:['111','010'],shapeName:'ㅜ자'},
 dragonteeth:{shape:['10','11'],shapeName:'모서리'},
 herbcase:{shape:['11','10','11'],shapeName:'ㄷ자'},
 ironspikes:{shape:['101','111'],shapeName:'ㄷ자'},
 jadependant:{shape:['01','11'],shapeName:'모서리'},
 oilflask:{shape:['10','11'],shapeName:'모서리'},
 ginseng:{w:1,h:3,shapeName:'장형'},
 explosive:{w:2,h:2,shapeName:'정방형'},
 toxicbottle:{shape:['11','10'],shapeName:'모서리'},
 revitalizer:{shape:['10','11'],shapeName:'모서리'},
 demonsaber:{shape:['10','10','11'],shapeName:'긴 ㄴ자'},
 venomdarts:{shape:['111','010'],shapeName:'양쪽 홈'},
 springfist:{shape:['11','10'],shapeName:'모서리'},
 moonflash:{shape:['01','01','11'],shapeName:'갈고리'},
 bloodfiend:{shape:['100','111'],shapeName:'긴 ㄴ자'},
 risingdragon:{shape:['11','10','10','11'],shapeName:'긴 받침'},
 firerain:{shape:['101','111'],shapeName:'ㄷ자'},
 jadehand:{w:2,h:2,shapeName:'정방형'}
};
for(const [id,profile] of Object.entries(ITEM_FOOTPRINTS)){
 const d=ITEMS[id];Object.assign(d,profile);
 if(d.shape){d.w=Math.max(...d.shape.map(row=>row.length));d.h=d.shape.length;}
}
for(const d of Object.values(ITEMS))d.shapeName??=d.w===1&&d.h===1?'한 칸':d.w===d.h?'정방형':d.w===1||d.h===1?'장형':'직사각형';

const ITEM_FIT_HINTS={
 sword:'긴 옆면을 비급과 보조품이 나눠 쓸 수 있어. 유운검법은 두 칸, 일선관월은 세 칸 길이로 나란히 붙여 봐.',
 moonblade:'안쪽 두 칸 홈에 유운검법·숫돌·비단검대 중 하나가 들어가. 비급을 넣을지 무기 강화에 쓸지 선택해.',
 swordbook:'두 칸 비급. 월영검의 홈에 넣거나, 긴 검의 한쪽을 차지하고 남는 접촉면을 다른 초식에 양보해.',
 swordpierce:'세 칸 검과 같은 길이야. 나란히 붙이고 양 끝에 다른 비급이나 보조품을 연결하기 좋아.',
 swordguard:'긴 검의 옆면을 감싸는 받침. 안쪽 두 칸은 비급 또는 보조품 자리로 활용할 수 있어.',
 saber:'안쪽 두 칸에 벽력도법이 꼭 맞아. 혈하삼첩과 엇물리면 가운데 한 칸에 혈옥매듭을 끼울 수 있어.',
 bloodsaber:'패왕도와 굽는 방향이 달라. 돌려서 두 칸 홈에 비급을 넣거나, 바깥 긴 면에 단악일도를 붙여 봐.',
 saberbook:'도의 두 칸 홈을 채우는 작은 비급. 홈을 보조품에 내주고 바깥에 붙이는 배치도 가능해.',
 saberbleed:'패왕도와 마주 걸면 3×3 안에 둘이 들어가고 한 칸이 남아. 그 칸의 혈옥매듭은 도에 출혈을 더해.',
 saberexecute:'네 칸을 길게 차지하는 대신 직선 가장자리에 정리하기 좋아. 모서리형 도·혈하삼첩과 공간을 비교해.',
 spear:'네 칸 옆면을 두 칸짜리 비급·창미술이 나눠 쓸 수 있어. 반대편에는 파갑관천을 나란히 붙여 봐.',
 dragonlance:'가운데 두 칸 홈은 유성창법·창미술·비단검대가 공유하는 자리야. 홈에 무엇을 넣느냐에 따라 바깥 연결을 바꿔 봐.',
 spearbook:'창 옆면의 절반을 쓰는 두 칸 비급. 나머지 절반에 창미술을 붙여 관통을 확보할 수 있어.',
 spearpierce:'백랍창과 길이가 같아 빈틈 없이 나란히 놓기 좋아. 다른 쪽 면은 보조품이나 추가 초식에 남겨 둬.',
 spearstorm:'네 칸 옆날과 끝의 받침으로 창을 감싸. 창을 한 칸 위로 빼면 옆날 전체가 맞물려.',
 darts:'아래 양쪽 한 칸 홈은 독낭·혈옥매듭 자리로 쓰기 좋아. 홈 밖의 비급을 연결할 면은 남겨 둬.',
 needles:'한 칸 홈에 독낭을 넣으면 3×2가 꽉 차. 바깥쪽은 낙성비도·만독귀침이나 추가 무기에 연결할 수 있어.',
 dartbook:'짧은 두 칸 비급이라 암기의 바깥 가장자리에 붙이기 쉬워. 독낭 홈을 막지 않는 쪽으로 돌려 봐.',
 dartpoison:'ㄷ자 홈은 독낭 자리로 활용할 수 있지만, 독낭은 무기에 직접 닿아야 해. 홈 입구에 암기를 붙여 봐.',
 dartstun:'암기를 바깥에서 감싸는 긴 모서리야. 독낭 홈과 보조품이 닿을 면을 함께 남겨 봐.',
 gauntlet:'청심장법과 엇물리면 2×3, 진산붕의 계단 홈에는 3×3으로 빈틈없이 들어가.',
 jadeglove:'2×2 정방형이라 금강호체의 큰 홈에 꼭 맞아. 철권갑을 쓰면 한 칸이 남아 약품을 넣을 수 있어.',
 fistbook:'두 칸짜리 작은 초식. 철벽호흡의 홈에 넣더라도 별도로 권 무기에 닿아야 활성화돼.',
 fistheal:'철권갑과 서로 어긋나게 맞물리면 2×3이 돼. 바깥 면에는 약초함이나 무공 보조품을 붙여 봐.',
 fistshock:'3×3 계단의 빈 세 칸에 철권갑이 들어가. 밀도를 높이는 대신 다른 비급을 붙일 권갑의 면이 줄어들어.',
 ironpalm:'큰 홈에 청옥수가 꼭 맞고 철권갑은 약품 한 칸을 남겨. 감싸면 공간은 절약되지만 안쪽 무기에 붙일 보조품 자리는 줄어.',
 phoenix:'모서리의 네 칸 빈 공간에 장비를 맞물릴 수 있어. 어떤 계열 무기든 직접 닿으면 활성화돼.',
 cloudstep:'두 칸짜리 공통 비급. 두 무기 사이를 잇거나 긴 무기의 남은 면을 쓰기 좋아. 두 무기에 닿아도 시전은 한 번이야.',
 stone:'두 무기 사이에 걸치면 양쪽 무기와 연결된 초식을 함께 강화해. 한 무기의 두 칸 홈을 채우는 선택도 가능해.',
 poison:'비도갑 양쪽 홈·폭우침갑 가운데 홈에 들어가. 무기와 직접 닿아야 하고 같은 독낭을 여러 개 붙여도 각각 합산해.',
 redthread:'비도갑의 작은 홈이나 패왕도·혈하삼첩 사이 한 칸에 들어가. 무기 기본 공격에 출혈을 더해.',
 silkwrap:'긴 무기의 옆면 또는 월영검·용린창의 두 칸 홈에 붙일 수 있어. 기본 공격을 빠르게 하는 용도야.',
 tassel:'백랍창의 옆면 절반이나 용린창 홈에 맞아. 창 전용 제한은 없으니 다른 무기와 공유해도 돼.',
 tigerseal:'모서리로 무기를 감싸거나 두 무기에 걸쳐 치명타 효과를 공유해. 공격용 홈을 차지하는 비용도 비교해 봐.',
 dragonteeth:'모서리형 무기 받침. 도·권갑 옆에 맞물리고, 두 무기에 동시에 닿으면 양쪽에서 흡혈을 얻어.',
 oilflask:'모서리 홈을 감싸며 무기에 화상을 더해. 작은 독낭보다 공간을 더 쓰지만 다른 지속 피해를 함께 쌓을 수 있어.',
 prayerbeads:'두 활성 무공 사이의 짧은 연결대로 쓸 수 있어. 여러 무공에 닿을수록 같은 두 칸의 효율이 높아져.',
 inkstone:'활성 무공 둘 사이에 걸치면 내공 회복 +0.8/초. 틈을 꽉 채우는 배치와 연결 수를 늘리는 배치를 비교해 봐.',
 jinglingbell:'세 갈래 면에 활성 무공을 모으면 재사용 단축을 공유해. 무공이 무기에도 직접 닿아야 한다는 점을 잊지 마.',
 innerbalanced:'인접 조건이 없는 2×3 덩어리야. 가장자리에 두면 무기와 비급이 연결할 면을 아낄 수 있어.',
 innerpoison:'한 칸 홈에 작은 도구나 약품을 넣어 공간을 줄여 봐. 심법 자체는 무기와 붙이지 않아도 적용돼.',
 innerblood:'도·권갑의 모서리와 엇물리는 심법이야. 인접 보너스는 없으므로 빈 공간 정리에 활용해.',
 inneriron:'아래 두 칸 홈에 비급이나 도구를 넣을 수 있어. 심법은 상시 효과이고, 넣은 비급의 무기 연결은 따로 필요해.',
 innerwind:'한 칸이 빈 모서리라 약품·독낭 옆에 두기 좋아. 공격 속도와 회피는 인접 없이 적용돼.',
 inneryang:'한 칸 홈에 약품이나 작은 도구를 넣어 빈틈을 줄여 봐. 내공과 무공 강화는 보따리 전체에 적용돼.',
 armor:'단순한 2×2 방어 장비야. 인접이 필요 없으니 연결이 바쁜 중앙보다 가장자리를 활용해.',
 herbcase:'한 칸 홈에 약품을 넣어 정리해 봐. 회복 강화는 인접과 관계없이 보따리 전체에 적용돼.',
 ironspikes:'한 칸 홈이 있는 방어 장비야. 약품을 채우거나 다른 장비의 돌출부와 맞물릴 수 있어. 인접 조건은 없어.',
 bambooamulet:'두 칸의 남는 가장자리나 홈을 채워 회피를 얻어. 어느 무기에 붙였는지는 효과와 무관해.',
 jadependant:'모서리의 빈 한 칸을 약품과 함께 채우기 좋아. 내공 증가는 인접 없이 적용돼.'
};
for(const [id,fitHint] of Object.entries(ITEM_FIT_HINTS))ITEMS[id].fitHint=fitHint;

export const BASE_KITS=['sword','saber','spear','dart','fist'];
export const KITS={
 sword:{name:'유운검객',weapon:'sword',art:'swordbook',support:'stone',desc:'빠른 검격과 치명타, 방어 초식을 엮는 균형형.'},
 saber:{name:'벽력도객',weapon:'saber',art:'saberbook',support:'stone',desc:'묵직한 일격, 출혈, 마무리 초식으로 압도한다.'},
 spear:{name:'유성창수',weapon:'spear',art:'spearbook',support:'tassel',desc:'관통과 연속 찌르기로 단단한 방어를 뚫는다.'},
 dart:{name:'낙성암수',weapon:'darts',art:'dartbook',support:'poison',desc:'다수의 암기로 중독과 출혈을 빠르게 쌓는다.'},
 fist:{name:'쇄석권사',weapon:'gauntlet',art:'fistbook',support:'armor',desc:'권장 연격에 회복과 보호 초식을 조합한다.'},
 sword2:{name:'매화검객',base:'sword',unlock:'kit-sword2',unlockCost:150,weapon:'sword',art:'swordguard',support:'silkwrap',desc:'매화호신의 보호막 뒤에서 비단검대로 검속을 올려 오래 버티며 베는 수비형.'},
 saber2:{name:'혈하도객',base:'saber',unlock:'kit-saber2',unlockCost:150,weapon:'saber',art:'saberbleed',support:'redthread',desc:'혈하삼첩과 혈옥매듭으로 출혈을 겹겹이 쌓아 말려 죽이는 출혈형.'},
 spear2:{name:'철벽창수',base:'spear',unlock:'kit-spear2',unlockCost:150,weapon:'spear',art:'cloudstep',support:'armor',desc:'철호심경과 운영보의 이중 방어막으로 버티며 찌르는 호위 창수.'},
 dart2:{name:'봉혈암수',base:'dart',unlock:'kit-dart2',unlockCost:150,weapon:'darts',art:'dartstun',support:'stone',desc:'봉혈수로 적의 맥을 끊고 숫돌로 비도 위력을 끌어올리는 제어형.'},
 fist2:{name:'청심권사',base:'fist',unlock:'kit-fist2',unlockCost:150,weapon:'gauntlet',art:'fistheal',support:'herbcase',desc:'청심장법의 기혈 회복을 약초함으로 키워 맞으면서 버티는 지구전형.'}
};
export const kitBase=(kit)=>KITS[kit]?.base||(KITS[kit]?kit:'sword');
export const BATTLE_TIME_LIMIT=120;
export const CONTRACTS={
 rough:{id:'rough',name:'험로',desc:'모든 적의 기혈이 20% 증가한다.',enemyHpMultiplier:1.2},
 empty:{id:'empty',name:'빈 전대',desc:'선금 없이 0은전으로 시작하고, 전투 승리 은전이 25% 줄어든다.',startGold:0,battleGoldMultiplier:.75,minBattleGold:1},
 rush:{id:'rush',name:'급행',desc:'전투 제한 시간이 120초에서 85초로 줄어든다.',timeLimit:85}
};
export const ENEMIES=[
 {id:'bandit',name:'길목도적',title:'남의 길을 막는 자',portrait:3,body:0,backIndex:0,location:'안개 낀 산길',hp:110,damage:7,interval:2.8,armor:0,gold:22,pattern:'basic',quote:'보따리만 내려놓고 가. 목숨까지 탐내는 건 아니니까.',hint:'무공 없이 기본 무기로만 일정하게 공격한다. 무기와 비급을 맞대어 초식을 활성화하자.',description:'약재 상자를 보더니, 도적이 칼을 빼 들었다.',back:'mountain',units:1},
 {id:'spearman',name:'적운당 창수',title:'닫힌 나루',portrait:4,body:1,backIndex:1,location:'청하 나루다리',hp:150,damage:9,interval:3,armor:1,gold:28,pattern:'spear',specialEvery:3,quote:'오늘은 나루도, 다리도 닫혔다. 돌아가라.',hint:'적운 군령패를 지녀 세 번째 무기 공격마다 강공이 온다. 방어막과 회복을 준비하자.',description:'통행 금지 팻말 아래, 적운당의 붉은 깃발이 걸려 있었다.',back:'bridge',units:1},
 {id:'assassin',name:'녹의 독침객',title:'봉인을 쫓는 그림자',portrait:5,body:2,backIndex:2,location:'낡은 주막',hp:190,damage:8,interval:2.6,armor:0,gold:30,pattern:'poison',specialEvery:3,poison:2,quote:'장부를 읽었나? 아직이라면, 모른 채 죽는 편이 낫다.',hint:'독낭을 무기에 붙여 적중마다 중독을 쌓는다. 청독산이나 회복 수단을 준비하자.',description:'문이 닫히자, 등잔 뒤에서 가느다란 침이 날아왔다.',back:'inn',units:1},
 {id:'duelist',name:'쌍도객 설호',title:'달빛을 가르는 두 칼',portrait:3,body:3,backIndex:0,location:'검푸른 대숲',hp:235,damage:10,interval:2.4,armor:1,gold:32,pattern:'duelist',specialEvery:3,quote:'네 이름을 들었다. 몰락한 표국의 마지막 표사라지.',hint:'적운 군령패를 지녀 세 번째 무기 공격마다 강공이 온다. 방어막·반격·회피 조합으로 버텨 보자.',description:'대숲 사이로 두 자루의 곡도가 서로 다른 궤적을 그렸다.',back:'bamboo',units:1},
 {id:'checkpoint',name:'철갑병과 길목도적',title:'약재에 매겨진 통행세',portrait:4,body:4,minions:[0],backIndex:1,location:'수로 검문소',hp:290,damage:12,interval:2.9,armor:3,gold:38,pattern:'armored',specialEvery:3,shield:24,quote:'관가의 물자라면 통행세부터 내라. 사람 목숨도 공짜가 아니다.',hint:'철호심경으로 방어력과 시작 방어막을 갖춘다. 관통·중독·출혈이 유리하다.',description:'창고에서 나온 구휼 상자가 검문소 뒤편에 쌓여 있었다.',back:'ferry',units:2},
 {id:'executor',name:'집행관 진백',title:'돌아갈 수 있는 마지막 길',portrait:4,body:5,backIndex:2,location:'폐역참',hp:380,damage:15,interval:3,armor:2,gold:46,pattern:'executor',specialEvery:3,quote:'표국 하나 다시 세울 돈을 주겠다. 장부만 두고 떠나라.',hint:'처형령을 지녀 기혈이 35% 이하로 떨어지면 공격과 무공 피해가 크게 오른다. 방어막과 회복으로 기혈을 유지하자.',description:'젖은 장부 위에 금괴 하나가 놓였다. 연우는 손을 대지 않았다.',back:'relay',units:1},
 {id:'levee',name:'추격 창수와 독침객',title:'물길마저 닫히기 전에',portrait:5,body:1,minions:[2],backIndex:1,location:'성 밖 제방',hp:420,damage:14,interval:2.6,armor:2,gold:40,pattern:'duo',specialEvery:3,poison:2,quote:'성까지 가지 못한다. 물러설 길도 이제 없다.',hint:'독낭이 붙은 무기로 중독을 쌓으며 무공을 펼친다. 청독산과 회복 약품을 창고에 두지 말고 보따리에 넣자.',description:'멀리 성벽이 보였지만, 제방 양쪽에서 발소리가 좁혀 왔다.',back:'levee',units:2},
 {id:'warehouse',name:'적운당 술사와 철갑병',title:'창고 안의 굶주림',portrait:4,body:6,minions:[4],backIndex:2,location:'구휼 창고',hp:510,damage:16,interval:2.9,armor:3,gold:44,pattern:'channeler',specialEvery:3,shield:30,quote:'이 물자는 당의 것이다. 굶주린 자에게 나눠 줄 의무는 없어.',hint:'흡공부를 지녀 무공이 적중할 때마다 내공을 소모시킨다. 내공 회복 심법이나 기본 공격 강화가 유용하다.',description:'구휼소의 인장이 찍힌 자루들이 천장까지 쌓여 있었다.',back:'warehouse',units:2},
 {id:'gatekeepers',name:'성문 쌍도객과 창수',title:'열어야 할 문',portrait:3,body:3,minions:[1],backIndex:3,location:'청하성 남문',hp:580,damage:17,interval:2.8,armor:3,gold:48,pattern:'gate',specialEvery:3,quote:'당주님의 명령이다. 아무도 문을 통과할 수 없다.',hint:'연마된 무기에 적운 군령패를 더해 세 번째 무기 공격마다 강공이 온다. 마지막 정비를 위한 물자를 아끼지 말자.',description:'문 안쪽에서 아이의 울음소리가 들렸다. 연우가 보따리 끈을 고쳐 맸다.',back:'gate',units:2},
 {id:'gwoakjin',name:'적운당주 곽진',title:'닫힌 문 앞의 마지막 표행',portrait:4,body:7,backIndex:3,location:'청하성 문루 광장',hp:760,damage:18,interval:2.8,armor:4,gold:0,pattern:'boss',specialEvery:3,intensifyAt:.5,phaseThreshold:.5,phaseDamage:1.35,phaseSpeed:1.25,phase2:{damage:1.35,interval:.8,armor:2},quote:'표사 하나가 세상을 바꿀 수 있을 것 같으냐?',hint:'적운비전(봉인)을 품고 있어 기혈이 50% 이하가 되면 각성해 공격 속도와 피해가 오르고 내공이 가득 찬다. 후반 공세에 대비해 방어와 회복을 챙기자.',description:'곽진은 성문 한가운데 섰다. 문 너머에는 약을 기다리는 사람들이 있었다.',back:'plaza',units:1}
];
export const STORY_VERSION=1;
export const DELIVERY_CONTRACT=Object.freeze({version:1,total:200,advance:30,balance:170,payer:'청하상회',receiver:'청하성 구휼소',guarantor:'만복'});
export const LEDGER_REWARDS=Object.freeze({clearBalance:DELIVERY_CONTRACT.balance,contractBonus:40,kitFirstClearBonus:80,roadBonus:5,fusionDiscoveryBonus:20,defeatPerBattle:6,kitUnlockCost:150});
const storyPage=(id,who,art,location,time,beat,text,extra={})=>({id,who,portrait:({연우:0,소연:1,만복:2,진백:4,곽진:4})[who]??0,art,location,time,beat,text,...extra});
export const SCENES={
 opening:[
 storyPage('opening-need','이야기','clinic','청하성 밖 · 임시 진료소','해가 진 뒤','끊어진 약길','소연은 마지막 약탕을 두 그릇으로 나눴다. 성 안 구휼소의 약은 이틀 전에 떨어졌고, 성 밖으로 나온 환자들까지 이곳에 몰려 있었다.'),
 storyPage('opening-debt','연우','contract','청하성 밖 · 상회 접객실','그날 밤','폐업을 앞둔 표사','“내일이면 표국 간판을 내리오. 빚이라도 갚고 문을 닫으려면, 오늘 안에 일을 맡아야 하오.” 연우는 낡은 표행패를 의뢰서 옆에 놓았다.'),
 storyPage('opening-cargo','소연','contract','청하성 밖 · 상회 접객실','그날 밤','두 가지 표물','“이 약재 상자를 새벽 배약 전에 성 안 구휼소까지 옮겨 주세요. 상회 감리가 적운당 창고에서 확보한 봉인 장부도 함께요.”'),
 storyPage('opening-client','만복','contract','청하성 밖 · 상회 접객실','그날 밤','의뢰인의 두 도장','“소연 의원과 우리 청하상회의 공동 의뢰요. 나는 상회 총관 만복이오. 물자를 빼앗긴 상회도 이번 일을 끝내야 하니, 보수는 상회가 책임지겠소.”'),
 storyPage('opening-payment','만복','contract','청하성 밖 · 상회 접객실','그날 밤','총보수 이백 은전','“총보수는 200은전. 선금 30은 지금 드리고, 잔금 170은 이미 상회에 따로 예치했소. 구휼소 수취증을 받으면 내가 지급하겠소.”'),
 storyPage('opening-risk','연우','contract','청하성 밖 · 상회 접객실','그날 밤','먼저 알아야 할 위험','“적운당이 나루와 남문을 막았다 들었소. 약재만 지키는 일이 아니라, 그들과 칼을 맞댈 수도 있다는 뜻이지?”'),
 storyPage('opening-disclosure','소연','contract','청하성 밖 · 상회 접객실','그날 밤','숨기지 않은 사정','“맞아요. 장부를 빼낸 뒤부터 상회 사람들도 쫓기고 있어요. 제가 함께 가서 환자를 돌보고, 도착하면 장부에 적힌 수령 내역을 직접 확인하겠어요.”'),
 storyPage('opening-support','만복','contract','청하성 밖 · 상회 접객실','그날 밤','혼자 떠나는 길이 아니다','“나는 운반꾼과 빈 수레를 모으겠소. 길이 열리면 뒤따라 들어가야 하니까. 중간에 소식이 생기면 폐역참으로 전해 주시오.”'),
 storyPage('opening-accept','연우','contract','청하성 밖 · 상회 접객실','그날 밤','값을 알고 맡은 일','“위험도, 받을 돈도 확인했소. 약재와 장부를 구휼소에 전하고 수취증을 받는 것으로 계약합시다.” 연우는 의뢰서의 빈칸에 이름을 썼다.'),
 storyPage('opening-depart','이야기','departure','청하성으로 향하는 산길','밤이 깊어질 무렵','마지막 표행의 시작','선금 30은전이 여행 주머니에 들어갔다. 연우는 약재 상자를 보따리 깊숙이 넣고, 소연과 함께 적운당이 막은 산길로 향했다.')
 ],
 reveal:[
 storyPage('reveal-after','이야기','ambush','낡은 주막','세 번째 싸움 뒤','독침이 노린 것','독침객이 쓰러지자 연우는 그의 손에서 장부를 되찾았다. 칼날에 잘린 봉인 사이로 붉은 도장이 찍힌 종이가 흘러나왔다.'),
 storyPage('reveal-open','소연','ledger','낡은 주막 · 등잔 앞','같은 밤','수취인의 이름','“잠깐, 여기에 제 이름이 있어요. 약재 서른 상자를 구휼소에 넘겼고, 제가 받았다고 적혀 있어요.” 소연은 같은 날짜의 진료 기록을 꺼냈다.'),
 storyPage('reveal-forgery','소연','ledger','낡은 주막 · 등잔 앞','같은 밤','받지 않은 물자','“그날 저희가 받은 건 하나도 없어요. 장부의 수령 도장도 제 것이 아니에요. 그런데 관가에는 구휼이 끝났다고 보고한 거군요.”'),
 storyPage('reveal-profit','연우','ledger','낡은 주막 · 등잔 앞','같은 밤','봉쇄의 이유','“물자를 가로채 놓고 길까지 막았군. 여기 따로 적힌 약값을 보시오. 굶주린 사람들이 비싼 약을 사도록, 곽진이 값을 세 번이나 올렸어.”'),
 storyPage('reveal-location','이야기','ledger','낡은 주막 · 등잔 앞','같은 밤','장부 끝의 창고','마지막 장에는 성 밖 구휼 창고의 위치와 출고 인영이 남아 있었다. 빼돌린 물자가 어디에 숨겨져 있는지, 처음으로 길이 보였다.'),
 storyPage('reveal-proof','소연','ledger','낡은 주막 · 등잔 앞','같은 밤','장부 한 권으로는','“곽진은 우리가 장부를 꾸몄다고 할 거예요. 원본에 찍힌 인장과 창고의 실물이 맞아야 해요. 저는 물자를 받은 적 없다는 증언을 할 수 있어요.”'),
 storyPage('reveal-plan','연우','ledger','주막 뒤뜰','같은 밤','배달을 끝낼 방법','“상자 하나만 밀어 넣어도 다음 약길이 다시 막히겠군. 창고에서 인장과 물자를 확보해 감찰관에게 보내고, 우리는 수레가 지나갈 남문을 열겠소.”'),
 storyPage('reveal-agree','소연','ambush','주막 뒤뜰','같은 밤','함께 맡는 몫','“창고의 약재와 제 진료 기록은 제가 대조할게요. 환자를 돌보는 일도요. 연우 씨 혼자 모든 일을 떠맡게 하지는 않겠어요.”'),
 storyPage('reveal-message','이야기','ambush','주막 뒤뜰','같은 밤','만복에게 보낸 전갈','연우는 주막의 상회 심부름꾼에게 창고 위치를 적어 건넸다. 만복에게 운반꾼을 폐역참으로 데려오라는 전갈이었다.'),
 storyPage('reveal-move','연우','ambush','대숲으로 이어지는 길','밤이 깊어진 뒤','위험을 줄이는 선택','“증거와 약을 한 손에 다 들고 가면 한 번에 빼앗기겠지. 만복과 만나면 길을 나누겠소. 우선 대숲을 지나 역참까지 갑시다.”')
 ],
 midpoint:[
 storyPage('midpoint-defeated','이야기','bribe','폐역참','여섯 번째 싸움 뒤','패자의 마지막 흥정','진백의 무기가 돌바닥을 굴렀다. 기둥에 기대 주저앉은 집행관은 피 묻은 손으로 품속의 금괴를 꺼내 놓았다.'),
 storyPage('midpoint-bribe','진백','bribe','폐역참','같은 밤','다시 내민 금괴','“이걸 가지면 네 표국 빚쯤은 갚고도 남는다. 장부만 놓고 돌아가라. 당주께는 내가 말해 주겠다.”',{body:5}),
 storyPage('midpoint-price','연우','bribe','폐역참','같은 밤','돈과 함께 팔아야 할 것','“장부를 넘기면 약값은 계속 오르고, 다음 표행도 네 당주 허락을 받아야겠지. 내 간판을 다시 달아 주는 돈이 아니라 목줄을 사는 돈이군.”'),
 storyPage('midpoint-refuse','연우','bribe','폐역참','같은 밤','이미 맺은 계약','“받을 돈은 상회에 예치돼 있소. 수취증을 가져가면 되는 일이지. 내일 맡을 일거리까지 팔면서 네 돈을 받을 이유는 없소.”'),
 storyPage('midpoint-arrival','이야기','resolve','폐역참 뒤뜰','잠시 뒤','전갈을 받은 사람','만복이 운반꾼 둘과 빈 수레를 끌고 도착했다. 그는 묶인 진백과 바닥의 금괴를 보고, 연우가 건넨 장부를 펼쳤다.'),
 storyPage('midpoint-backup','만복','resolve','폐역참 뒤뜰','같은 밤','상회의 책임','“전갈을 받고 바로 왔소. 장부에 우리 물자도 있군. 진백은 운반꾼 한 사람이 지키게 하고, 나머지는 창고로 함께 갑시다.”'),
 storyPage('midpoint-division','연우','resolve','폐역참 뒤뜰','같은 밤','갈라 보낼 두 길','“창고를 열면 증거는 만복이 맡아 주시오. 소연 의원과 나는 약을 싣고 남문으로 가겠소. 곽진이 우리를 막는 동안 증거부터 성 안으로 보내는 거요.”'),
 storyPage('midpoint-route','만복','resolve','폐역참 뒤뜰','같은 밤','사람 하나가 지날 문','“상회 연락책이 북수문의 점검문을 드나들 수 있소. 사람 하나와 문서 꾸러미는 통하지만 수레는 못 지나오지. 감찰관에게 가는 길은 내가 맡겠소.”'),
 storyPage('midpoint-witness','소연','resolve','폐역참 뒤뜰','같은 밤','의뢰인의 승인','“제 진료 기록을 붙여 증언서를 쓰겠어요. 의뢰인으로서 장부를 감찰관께 바로 인계하는 데 동의해요. 그 인계까지 제가 수취증에 확인하겠어요.”'),
 storyPage('midpoint-resume','이야기','resolve','폐역참을 나서는 길','새벽이 오기 전','각자의 몫을 정하고','연우는 금괴를 진백의 압수품 주머니에 넣어 묶었다. 빗속으로 다시 나서는 일행 뒤에서 빈 수레의 바퀴가 움직이기 시작했다.')
 ],
 proof:[
 storyPage('proof-open','이야기','warehouse','성 밖 구휼 창고','여덟 번째 싸움 뒤','쓰러진 문지기 너머','창고를 지키던 술사와 철갑병이 쓰러졌다. 연우가 빗장을 걷어 내자, 구휼소 이름이 찍힌 약재 상자와 곡식 자루가 벽을 따라 모습을 드러냈다.'),
 storyPage('proof-goods','소연','warehouse','성 밖 구휼 창고','같은 밤','주문했던 약재','“이건 세 달 전에 주문한 약이에요. 여기 날짜와 품목이 장부와 같아요.” 소연은 봉인을 하나씩 확인하며 멀쩡한 약재를 운반꾼에게 넘겼다.'),
 storyPage('proof-seal','만복','warehouse','구휼 창고 · 출납 탁자','같은 밤','맞아떨어진 인장','“출납 인장도 찾았소. 장부의 출고 도장, 상자의 봉인, 이 인장이 모두 같아. 곽진의 창고에서 물자가 빠져나가지 않았다는 증거요.”'),
 storyPage('proof-testimony','소연','warehouse','구휼 창고 · 출납 탁자','같은 밤','서명한 증언서','“수령 기록은 거짓이라는 증언서예요. 제 진료 기록을 함께 붙였어요.” 소연은 이름을 쓰고 자기 도장을 찍어, 위조된 수령 도장 옆에 나란히 놓았다.'),
 storyPage('proof-package','연우','dispatch','창고 뒤 · 북수문으로 이어지는 물가','같은 밤','승인받은 인계','“장부 원본, 실물 인장, 의원의 증언서. 소연 의원이 승인한 대로 감찰관께 인계하시오.” 연우가 꾸러미를 봉하자 만복은 상회 연락책을 불러 세웠다.'),
 storyPage('proof-dispatch','만복','dispatch','창고 뒤 · 북수문으로 이어지는 물가','같은 밤','성 안으로 보낸 손','“북수문으로 들어가 감찰관께 직접 전하게. 수비대를 남문으로 보내 달라고 청하고, 회신은 우리에게 가져오게.” 연락책은 꾸러미를 품 안에 묶고 쪽배에 올라 북수문으로 떠났다.'),
 storyPage('proof-ownership','만복','warehouse','성 밖 구휼 창고','같은 밤','되찾은 물자의 주인','“이건 곽진의 전리품도, 우리의 보수도 아니오. 원래 구휼소와 마을에 갈 물자지. 품목을 적어 두고 운반꾼들이 지키게 하겠소.”'),
 storyPage('proof-load','소연','warehouse','성 밖 구휼 창고','동트기 한 시진 전','먼저 실어야 할 약','“열이 높은 환자에게 쓸 약부터 실어 주세요. 나머지 물자는 길이 열리는 대로 뒤따라오면 돼요.” 빈 수레가 약재로 채워졌다.'),
 storyPage('proof-prepare','만복','warehouse','창고 앞 수레','동트기 한 시진 전','남문 앞의 마지막 정비','“상회에서 가져온 호위 물자도 여기 있소. 필요한 것을 골라 장비를 정비하시오. 나는 수레를 따라가며 연락책의 회신을 받겠소.”'),
 storyPage('proof-leave','연우','warehouse','청하성 남문으로 가는 길','동트기 한 시진 전','이제 열어야 할 길','“증거는 다른 길로 갔소. 우린 약을 기다리는 사람들에게 갑시다.” 연우가 수레 앞에 서고, 소연은 약재가 흔들리지 않게 끈을 다시 묶었다.')
 ],
 boss:[
 storyPage('boss-blockade','이야기','gate','청하성 남문 · 문루 광장','아홉 번째 싸움과 정비 뒤','마지막으로 막아선 자','성문 경비들을 돌파한 뒤, 일행은 문루 앞에서 다시 멈췄다. 적운당주 곽진이 닫힌 대문을 등지고 서 있었다.'),
 storyPage('boss-reply','만복','gate','청하성 남문 · 문루 광장','동트기 직전','돌아온 회신','“연락책이 돌아왔소! 감찰관이 세 증거를 대조해 곽진의 체포 명령을 내렸소. 수비대가 성 안에서 남문으로 오고 있소.”'),
 storyPage('boss-charge','소연','gate','청하성 남문 · 문루 광장','동트기 직전','숨길 수 없어진 장부','“거짓 수령 도장도, 빼돌린 약재도 확인됐어요. 길을 막아 약값을 올린 일까지요. 이제 문을 열고 물자를 돌려주세요.”'),
 storyPage('boss-threat','곽진','gate','청하성 남문 · 문루 광장','동트기 직전','칼로 지키려는 금고','“감찰관의 종잇장이 내 칼을 막아 주더냐? 수비대가 오기 전에 너희를 베고 빠져나가면 그만이다.” 곽진이 연우 앞으로 칼끝을 내밀었다.',{body:7}),
 storyPage('boss-protect','연우','gate','청하성 남문 · 문루 광장','동트기 직전','물러설 자리는 뒤에','“네가 달아나면 또 다른 길을 막겠지. 여기서 무기를 내려놓아라.” 연우는 곽진과 약 수레 사이로 걸어 나갔다.'),
 storyPage('boss-cover','소연','gate','청하성 남문 · 문루 광장','동트기 직전','지켜야 할 사람들','“운반꾼들은 수레와 함께 문기둥 뒤로 가세요! 만복 님, 수비대가 도착하면 이쪽으로 안내해 주세요.” 소연이 다친 사람들을 뒤로 물렸다.'),
 storyPage('boss-challenge','곽진','duel','청하성 남문 · 문루 광장','새벽 첫 빛','마지막 칼끝','“표사 하나가 끝까지 나를 막겠다는 것이냐!” 곽진의 칼날에 붉은 기운이 맺혔다.',{body:7}),
 storyPage('boss-answer','연우','duel','청하성 남문 · 문루 광장','새벽 첫 빛','배달을 끝내기 위해','“그래. 네 뒤에 받는 사람이 있으니까.” 연우는 곽진의 첫 걸음을 향해 무기를 세웠다.')
 ],
 ending:[
 storyPage('ending-victory','이야기','arrest','청하성 남문 · 문루 광장','열 번째 싸움 뒤','칼이 멎은 자리','곽진의 칼이 손에서 튕겨 나갔다. 연우는 쓰러진 당주의 앞을 막고, 마지막까지 약 수레를 등 뒤에 두었다.'),
 storyPage('ending-arrest','이야기','arrest','청하성 남문 · 문루 광장','새벽','신병 인계','감찰관의 체포 명령서를 든 수비대장이 곽진을 결박했다. 병사 일부는 역참에 묶인 진백을 인계받으러 떠났고, 나머지는 창고의 구휼 물자를 지키러 갔다.'),
 storyPage('ending-gate','이야기','relief','청하성 남문 안쪽','새벽','열린 문으로 들어간 약','수비대가 빗장을 걷자 약 수레가 성 안으로 들어갔다. 문 밖에 남은 운반꾼들에게도 신호가 전해졌고, 창고의 구휼 물자가 그 뒤를 따르기 시작했다.'),
 storyPage('ending-care','소연','relief','청하성 구휼소','새벽 배약 시간','끓기 시작한 약탕','“열이 심한 환자부터 이쪽으로 데려오세요. 곡식은 뒷마당에서 나눠 주세요.” 소연은 상자를 열자마자 약을 달이고, 기다리던 의원들에게 약재를 건넸다.'),
 storyPage('ending-result','이야기','relief','청하성 구휼소','첫 배약이 끝난 뒤','제때 도착한 한 상자','밤새 신음하던 아이가 몸을 일으켜 약그릇을 받았다. 보호자는 다음 약도 있다는 소연의 말을 듣고, 처음으로 안도의 숨을 내쉬었다.'),
 storyPage('ending-receipt','소연','payment','청하성 구휼소 · 접수 탁자','그날 아침','수취 확인','“약재는 이상 없이 받았어요. 장부도 제가 승인한 대로 감찰관께 인계됐고요.” 소연은 약재 수령과 장부 인계를 함께 적은 수취증에 서명하고 구휼소의 도장을 찍었다.'),
 storyPage('ending-payment','만복','payment','청하성 구휼소 · 접수 탁자','그날 아침','약속한 잔금','“수취증 확인했소. 예치해 둔 잔금 170은전이오. 출발 때 드린 선금 30을 합쳐, 총보수 200은전의 지급을 마치겠소.”'),
 storyPage('ending-account','연우','payment','청하성 구휼소 · 접수 탁자','그날 아침','빚을 갚을 수 있는 돈','연우는 은전과 지급 명세를 대조하고 수령란에 이름을 썼다. “정확하오. 이만하면 밀린 빚을 갚고도 간판을 손볼 돈은 남겠군.”'),
 storyPage('ending-restored','만복','relief','청하성 구휼소 앞','그날 아침','제자리로 돌아가는 것','“구휼 재물은 목록대로 마을에 돌려보내겠소. 연우의 보수는 상회 예치금에서 냈으니 약값에서 덜어 낼 일도 없고. 이제 적운당의 통행세 없이 수레를 보낼 수 있겠군.”'),
 storyPage('ending-offer','소연','payment','청하성 구휼소 · 접수 탁자','그날 아침','새 의뢰서','“북쪽 마을로도 약을 보내야 해요. 이번에도 상회와 함께 정식 의뢰를 내려고요.” 소연은 목적지와 보수가 적힌 새 의뢰서를 내밀었다.'),
 storyPage('ending-terms','연우','payment','청하성 구휼소 · 접수 탁자','그날 아침','다음 길의 조건','“인원 둘과 수레 한 대는 더 필요하오. 길을 먼저 확인하고 날짜를 정합시다.” 연우는 새 의뢰서를 접어, 끝난 표행의 수취증과 나란히 보관했다.'),
 storyPage('ending-renewal','이야기','renewal','연우의 표국','보름 뒤','마지막이 아니었던 표행','연우는 빚을 청산한 문서를 받아 낡은 간판 아래 걸었다. 청하상회의 새 계약으로 수레를 고치고 표사 한 사람을 더 들였다. 닫으려던 문 앞에서, 다음 표행을 떠날 준비가 시작됐다.')
 ]
};
export const SCENE_TITLES={opening:'위험과 보수가 적힌 의뢰',reveal:'약길을 막은 이유',midpoint:'팔지 않은 내일',proof:'증거와 약이 갈 두 길',boss:'남문 앞의 마지막 칼',ending:'수취, 정산, 그리고 다음 길'};
export const SCENE_SUMMARIES={
 opening:{summary:'폐업을 앞둔 표사 연우는 소연 의원과 청하상회의 공동 의뢰를 받았다. 적운당과 싸울 위험을 확인했고, 선금 30은전과 상회에 예치된 잔금 170은전의 계약을 맺었다.',objective:'새벽 배약 전에 약재와 봉인 장부를 청하성 구휼소에 전달하고 수취증을 받는다.'},
 reveal:{summary:'주막의 습격으로 봉인이 찢어지면서 허위 수령 장부가 드러났다. 곽진은 구휼 물자를 빼돌리고 약길을 막아 값을 올렸다. 연우는 물자와 증거를 함께 확보할 계획을 세웠다.',objective:'폐역참에서 만복과 합류한 뒤, 장부에 적힌 창고를 확인한다.'},
 midpoint:{summary:'쓰러진 진백이 금괴로 장부를 사려 했지만 연우는 거절했다. 만복과 운반꾼들이 합류했고, 증거는 북수문 연락책에게, 약 수레는 연우와 소연에게 맡기기로 했다.',objective:'창고를 열어 장부 원본과 맞는 인장·물자를 찾고 소연의 증언을 보탠다.'},
 proof:{summary:'장부 원본, 창고의 실물 인장, 소연의 증언서가 갖춰졌다. 소연이 장부의 감찰관 직송을 승인했고, 만복은 연락책에게 세 증거를 맡겨 북수문으로 보냈다. 되찾은 구휼 물자는 운반꾼들이 지키고 약부터 수레에 실었다.',objective:'남문을 돌파해 약 수레의 길을 열고 감찰관의 회신을 받는다.'},
 boss:{summary:'감찰관이 증거를 대조해 체포 명령을 내렸고 수비대가 남문으로 오고 있다. 곽진은 일행을 베고 도주하려 한다. 연우는 약 수레 앞에서 곽진을 막아섰다.',objective:'곽진을 쓰러뜨리고 구휼소까지 표물을 안전하게 인계한다.'},
 ending:{summary:'곽진은 수비대에 인계됐고 약재와 곡식은 구휼소와 마을에 돌아갔다. 소연이 수취증에 서명하고 만복이 상회 예치금으로 잔금 170은전을 지급했다. 연우는 빚을 갚고 정식 계약으로 표국을 다시 꾸렸다.',objective:'수취와 총보수 200은전의 정산을 확인하고 다음 표행을 준비한다.'}
};
export const ROUTE=['산길','나루','주막','대숲','검문소','폐역참','제방','창고','성문','곽진'];
export const SHOP_STAGES=[2,5,8];
export const REST_STAGES=[3,6,9];
export const EVENT_STAGES=[1,4,7];
const eventEntry=(id,title,body,choices,extra={})=>({id,title,body,choices,...extra});
export const EVENTS={
 elder:eventEntry('elder','상처 입은 노객','길가 바위 아래에 피를 흘리는 늙은 협객이 기대어 있다. 붉은 깃발을 든 무리에게 쫓기다 다리를 다친 모양이다. 발소리가 멀지 않은 곳에서 들려온다.',[{id:'carry',mark:'義',label:'업고 간다 — 기혈 −18, 2등급 무공 1개',hint:'내 계열의 갖지 않은 2등급 무공 우선, 없으면 공통 2등급 무공',hpCost:18,grantPool:'familyArt2',result:'노객을 업고 샛길로 빠져나오자 숨이 턱까지 찼지만, 그는 고맙다며 품속의 비급 한 권을 건넸다.'},{id:'medicine',mark:'藥',label:'금창약을 건넨다 — 금창약 1개 소모, 최대 기혈 +12, 기혈 +12',hint:'금창약을 지니고 있어야 선택할 수 있다',consumeItem:'medicine',maxHpDelta:12,hpGain:12,result:'노객이 약을 바르고 한숨을 돌린 뒤, 기혈을 추스르는 호흡 한 구절을 일러 주었다.'},{id:'pass',mark:'行',label:'그냥 지나간다 — 효과 없음',result:'연우는 보따리 끈을 고쳐 매고 말없이 지나갔다.'}]),
 gamble:eventEntry('gamble','주막 투전판','길목 주막의 낡은 탁자 둘레로 장사꾼과 행객들이 모여 주사위를 굴리고 있다. 판을 잡은 사내가 연우의 허리춤을 보더니 빈자리를 턱으로 가리킨다.',[{id:'bet20',mark:'賭',label:'20은전을 건다 — 50% 확률로 45은전(실패 시 20은전 상실)',costGold:20,chance:.5,winGold:45,winResult:'주사위가 원하는 눈으로 멈추자, 사내가 혀를 차며 45은전을 밀어 주었다.',loseResult:'주사위가 빗나가자 사내가 웃으며 20은전을 쓸어 갔다.'},{id:'bet40',mark:'賭',label:'40은전을 건다 — 50% 확률로 90은전(실패 시 40은전 상실)',costGold:40,chance:.5,winGold:90,winResult:'큰 판에서 눈이 맞아떨어져 90은전을 챙겨 들고 자리를 일어섰다.',loseResult:'마지막 주사위가 어긋나며 판돈 40은전이 그대로 날아갔다.'},{id:'pass',mark:'行',label:'그냥 지나간다 — 효과 없음',result:'연우는 시끄러운 주막을 등지고 다시 길에 올랐다.'}]),
 rusty:eventEntry('rusty','녹슨 검','무너진 돌담 틈에 붉은 녹이 두껍게 슨 검 한 자루가 꽂혀 있다. 날은 무디고 손잡이 끈도 삭았지만, 검신의 무게만큼은 범상치 않다.',[{id:'take',mark:'劍',label:'줍는다 — 녹슨 검 획득(보따리에 두고 3승 시 계열 2등급 무기)',grantItem:'rustyblade',result:'녹슨 검을 뽑아 짐에 얹었다. 싸움을 거듭하다 보면 녹 아래 숨은 날이 드러날지도 모른다.'},{id:'scrap',mark:'鐵',label:'고철로 판다 — 은전 +8',goldGain:8,result:'지나가던 엿장수에게 녹슨 쇠를 넘기고 은전 8개를 받았다.'},{id:'pass',mark:'行',label:'그냥 지나간다 — 효과 없음',result:'쓸모없는 짐을 늘릴 여유는 없다. 검을 그대로 두고 발걸음을 옮겼다.'}],{maxStage:4}),
 smith:eventEntry('smith','떠돌이 대장장이','길가 빈터에 작은 화덕을 피워 놓은 대장장이가 쇠를 두드리고 있다. 지나는 나그네의 무기를 손봐 주며 노잣돈을 버는 모양이다.',[{id:'forge',mark:'鍛',label:'무기를 맡긴다 — 25은전, 가장 낮은 단계 무기 1개 +1단계',costGold:25,upgradeKind:'weapon',result:'대장장이가 화덕에 날을 달구고 벼려 내자 무기의 손맛이 한결 묵직해졌다.'},{id:'stone',mark:'石',label:'숫돌을 산다 — 10은전, 숫돌 1개',costGold:10,grantItem:'stone',result:'은전 10개를 치르고 결이 고운 숫돌 하나를 챙겼다.'},{id:'pass',mark:'行',label:'그냥 지나간다 — 효과 없음',result:'망치 소리를 뒤로하고 서둘러 길을 재촉했다.'}]),
 shrine:eventEntry('shrine','폐사당','잡초가 허리까지 자란 작은 사당 안, 금빛이 벗겨진 불상이 조용히 서 있다. 향로에는 식은 재가 남아 있고, 불상 뒤 어둠 속에 낡은 궤짝 하나가 보인다.',[{id:'incense',mark:'香',label:'향을 올린다 — 10은전, 최대 기혈 +10, 기혈 +10',costGold:10,maxHpDelta:10,hpGain:10,result:'시주함에 은전을 넣고 향을 피우자, 묵은 피로가 가시며 숨결이 차분해졌다.'},{id:'chest',mark:'匣',label:'불상 뒤 궤짝을 연다 — 60% 확률로 2등급 보조품 1개, 40% 확률로 기혈 −22',chance:.6,grantPool:'support2',failHpCost:22,winResult:'먼지 쌓인 궤짝 안에서 쓸 만한 보조품 하나를 찾아냈다.',loseResult:'뚜껑을 열자 숨겨 둔 독침이 튀어나와 팔을 스치고 지나갔다.'},{id:'pass',mark:'行',label:'그냥 지나간다 — 효과 없음',result:'낡은 사당에 고개만 숙이고 발길을 돌렸다.'}]),
 herbalist:eventEntry('herbalist','약초꾼','약초 바구니를 가득 멘 약초꾼이 가파른 비탈 아래서 숨을 고르고 있다. 연우의 행색을 보더니 약값이 있으면 상처를 봐주겠다고 말을 건넨다.',[{id:'heal',mark:'藥',label:'치료를 받는다 — 15은전, 최대 기혈의 40% 회복',costGold:15,healRatio:.4,result:'약초꾼이 갓 찧은 약초를 붙여 주자 쓰리던 상처가 눈에 띄게 가라앉았다.'},{id:'carry',mark:'荷',label:'짐을 들어 준다 — 기혈 −10, 금창약 1개 + 청독산 1개',hpCost:10,grantItems:['medicine','antidote'],result:'비탈 너머까지 바구니를 옮겨 주느라 진이 빠졌지만, 약초꾼이 약 두 봉지를 답례로 건넸다.'},{id:'pass',mark:'行',label:'그냥 지나간다 — 효과 없음',result:'약초꾼에게 짧게 인사를 남기고 갈 길을 갔다.'}]),
 hermit:eventEntry('hermit','은거 고수','물안개 낀 바위 위에서 백발의 노인이 나뭇가지로 허공을 긋고 있다. 지나가던 연우의 걸음을 멈춰 세우더니, 한 수 겨뤄 보겠느냐고 조용히 묻는다.',[{id:'lesson',mark:'武',label:'초식을 청한다 — 최대 기혈 −12, 가장 낮은 단계 무공 1개 +1단계',maxHpDelta:-12,upgradeKind:'art',result:'거친 대련에 내상을 입어 기혈이 줄었지만, 막혀 있던 초식의 흐름이 트였다.'},{id:'breathe',mark:'氣',label:'호흡을 배운다 — 20은전, 최대 기혈 +16, 기혈 +16',costGold:20,maxHpDelta:16,hpGain:16,result:'노잣돈을 올리고 단전 호흡을 익히자 몸 안에 묵직한 기운이 자리 잡았다.'},{id:'pass',mark:'行',label:'그냥 지나간다 — 효과 없음',result:'연우는 정중히 포권을 하고 물안개 너머로 걸어갔다.'}]),
 cart:eventEntry('cart','버려진 수레','바퀴가 부러진 상인 수레가 길 옆 도랑에 기울어져 있다. 덮개 아래로 약병과 자루 몇 개가 보이지만, 건너편 수풀이 묘하게 고요하다.',[{id:'search',mark:'車',label:'뒤진다 — 1~2등급 소모품 2개(서로 다름), 30% 확률로 매복 기혈 −15',grantPool:'consumable12',grantCount:2,ambushChance:.3,ambushHpCost:15,winResult:'수레 안을 재빨리 훑어 쓸 만한 소모품 두 가지를 무사히 챙겼다.',loseResult:'물건을 챙기는 순간 수풀에서 기습이 날아들어 상처를 입은 채 빠져나왔다.'},{id:'pass',mark:'行',label:'그냥 지나간다 — 효과 없음',result:'함정일지 모른다는 생각에 수레를 멀리 돌아 지나갔다.'}]),
 blackmarket:eventEntry('blackmarket','암상인','후미진 바위 그늘 아래, 검은 삿갓을 눌러쓴 사내가 작은 궤를 펼쳐 놓고 있다. 관가나 상회에서는 구할 수 없는 물건이라며 낮은 목소리로 흥정을 걸어온다.',[{id:'buy',mark:'密',label:'귀한 물건을 산다 — 30은전, 3등급 기물 1개(내 계열 무공 우선)',costGold:30,grantPool:'tier3',result:'은전 30개를 건네자 암상인이 천에 싸 둔 귀한 기물 하나를 내밀었다.'},{id:'blood',mark:'血',label:'혈단을 판다 — 최대 기혈 −15, 은전 +35',maxHpDelta:-15,goldGain:35,result:'기혈을 덜어 낸 대가로 묵직한 은전 주머니를 받아 들었다.'},{id:'pass',mark:'行',label:'그냥 지나간다 — 효과 없음',result:'수상한 거래는 사양하고 그늘을 벗어났다.'}],{minStage:4}),
 spar:eventEntry('spar','길 위의 비무','산길 한가운데서 젊은 무인이 칼집을 쥔 채 앞을 가로막는다. 원한은 없으나 강호에 나온 김에 실력을 겨뤄 보고 싶다며, 이기면 노잣돈을 내놓겠다고 말한다.',[{id:'accept',mark:'比',label:'받아들인다 — 기혈 −25, 은전 +30, 최대 기혈 +6',hpCost:25,goldGain:30,maxHpDelta:6,result:'거친 합을 주고받으며 상처를 입었지만, 무인은 약속대로 은전을 건네고 고개를 숙였다.'},{id:'pass',mark:'行',label:'그냥 지나간다 — 효과 없음',result:'지금은 표물을 옮기는 길이 먼저다. 칼을 뽑지 않고 옆으로 비켜 지나갔다.'}])
};
export const ROAD_STAGES=[1,2,3,4,5,6,7,8];
const roadEntry=(id,name,mark,desc,risky,extra={})=>({id,name,mark,desc,risky,...extra});
export const ROADS={
 main:roadEntry('main','큰길','道','널찍한 본길을 따라 정면으로 나아간다.',false),
 elite:roadEntry('elite','험한 샛길','險','강적이 버티고 선 험로를 뚫고 귀한 전리품을 노린다.',true,{enemyHpMultiplier:1.15,enemyWeaponLevelBonus:1,maxEnemyWeaponLevel:3,goldMultiplier:1.5,guaranteedHigherTier:true}),
 ambush:roadEntry('ambush','야습의 지름길','襲','어둑한 샛길로 돌아 적의 빈틈을 먼저 찌른다.',false,{enemyStartDelay:2,rewardCount:2,excludeMedicineReward:true}),
 ridge:roadEntry('ridge','고갯길','嶺','가파른 고개를 넘느라 숨이 차지만 기혈이 한결 단단해진다.',true,{hpLossRatio:.12,minHpAfterLoss:1,winMaxHpBonus:10,winHpBonus:10}),
 market:roadEntry('market','장터길','市','번잡한 장터 언저리에서 싸우며 두둑한 노잣돈을 챙긴다.',true,{enemyHpMultiplier:1.1,goldMultiplier:1.6}),
 spring:roadEntry('spring','약수터 길','泉','맑은 약수로 상처를 씻고 숨을 고른 뒤 길을 잇는다.',false,{healRatio:.25,goldMultiplier:0})
};
const fusionEntry=(result,weapon,support)=>({result,weapon,support});
export const FUSIONS=[
 fusionEntry('meteorblade','sword','silkwrap'),
 fusionEntry('demonsaber','saber','stone'),
 fusionEntry('armybreaker','spear','tassel'),
 fusionEntry('venomdarts','darts','poison'),
 fusionEntry('springfist','gauntlet','herbcase'),
 fusionEntry('moonflash','moonblade','tigerseal'),
 fusionEntry('bloodfiend','bloodsaber','redthread'),
 fusionEntry('risingdragon','dragonlance','stone'),
 fusionEntry('firerain','needles','oilflask'),
 fusionEntry('jadehand','jadeglove','dragonteeth')
];
export const KIND_LABEL={weapon:'무기',art:'무공',inner:'심법',support:'보조품',consumable:'약품'};
export const TAG_LABEL={sword:'검',saber:'도',spear:'창',dart:'암기',fist:'권',any:'공통'};
