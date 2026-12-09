# magpie-musicbuddy

鎶?[MusicBuddy](https://www.musicbuddy.cn)锛堣吘璁煶涔愮殑 AI 闊充箰鍒涗綔骞冲彴锛夎处鍙烽噷鐨勬ā鍨嬶紝鎺ヨ繘 [Magpie](https://github.com/yetone/magpie) 鍜?[OpenCode](https://opencode.ai)銆?
寰俊鎵爜鐧诲綍锛屾ā鍨嬪垪琛ㄨ嚜鍔ㄥ悓姝ワ紝鍥炲娴佸紡杩斿洖锛岀Н鍒嗕綑棰濇樉绀哄湪鐢ㄩ噺鍗′笂銆?
> 闈炲畼鏂规彃浠躲€傝蛋鐨勬槸 MusicBuddy 缃戦〉绔帴鍙ｏ紝璐﹀彿闇€瑕佺櫧鍚嶅崟鍐呮祴璧勬牸锛屾帴鍙ｉ殢鏃跺彲鑳藉彉鍖栥€?
## 鐗规€?
- **寰俊鎵爜鐧诲綍**锛氱偣涓€涓嬪氨璧锋湰鍦扮櫥褰曢〉锛屽井淇℃壂鐮佺‘璁わ紝token 浜ょ粰 Magpie 淇濈
- **妯″瀷鑷姩鍚屾**锛歚GET /api/agui/models`锛屽彇 `category=text` 鐨勬ā鍨?- **娴佸紡鍥炲**锛欰G-UI 浜嬩欢娴佺炕璇戞垚 OpenAI SSE锛宍reasoning_content` 涓€骞堕€忓嚭
- **绉垎鐢ㄩ噺鍗?*锛氬彲鐢ㄧН鍒嗕綑棰?+ 姣忔棩鐧诲綍濂栧姳鐨勭鍒拌褰?- **浼氳瘽缁帴**锛氭寜瀵硅瘽鍘嗗彶鍝堝笇澶嶇敤 MusicBuddy 鐨?session锛屽杞笂涓嬫枃涓嶆柇

## 瀹夎

鍏堣 Magpie锛?https://usemagpie.ai>锛夛紝鐒跺悗浜岄€変竴銆?
**A. 鐩存帴涓嬭浇锛堜笉瑁?git锛?*

鍒?[Releases](https://github.com/wangning051203-sys/magpie-musicbuddy/releases/latest) 涓?`magpie-musicbuddy-v0.1.1.zip`锛岃В鍘嬪埌浠绘剰鐩綍锛岀劧鍚庯細

```powershell
magpie plugin add "瑙ｅ帇鍑烘潵鐨勭洰褰?
```

**B. 浠庢簮鐮?*

```powershell
git clone https://github.com/wangning051203-sys/magpie-musicbuddy.git
magpie plugin add ./magpie-musicbuddy
```

鎴栬€呯敤缁濆璺緞锛?
```powershell
magpie plugin add "C:\path\to\magpie-musicbuddy"
```

瑁呭ソ涔嬪悗 `magpie plugin list` 閲屽簲璇ヨ兘鐪嬪埌锛?
```
magpie-musicbuddy  on
  musicbuddy (MusicBuddy, 5 models)  not signed in 路 magpie plugin login musicbuddy
```

## 鐧诲綍

鍥惧舰鐣岄潰閲岀偣 MusicBuddy 鍗＄墖涓婄殑銆屽井淇℃壂鐮佺櫥褰?MusicBuddy銆嶏紝鎴栬€呭湪缁堢锛?
```powershell
magpie plugin login musicbuddy
```

娴忚鍣ㄤ細鎵撳紑涓€涓湰鍦伴〉闈紝閲岄潰鏄井淇′簩缁寸爜锛涙壂鐮佺‘璁ゅ悗绐楀彛鑷姩鏀跺熬锛宼oken 淇濆瓨杩?Magpie锛堢害 30 澶╂湁鏁堬紝杩囨湡閲嶆柊鎵竴娆★級銆?
## 鐢ㄨ捣鏉?
妯″瀷鍦ㄧ綉鍏抽噷甯?`musicbuddy/` 鍓嶇紑锛?
```powershell
curl.exe -sS -H "content-type: application/json" `
  -d '{"model":"musicbuddy/glm-5.3","messages":[{"role":"user","content":"浣犲ソ"}]}' `
  http://127.0.0.1:3425/v1/chat/completions
```

缁欐煇涓?Agent 鎹㈡ā鍨嬶細

```powershell
magpie models                          # 鐪嬫墍鏈夊彲閫夌殑 provider/model
magpie claude musicbuddy/glm-5.3       # 璁?Claude Code 鐢ㄥ畠
```

## 宸茬煡闄愬埗

1. **涓嶆敮鎸?function calling**锛坄tool_call: false`锛夈€傞€傚悎鑱婂ぉ绫?Agent锛涢渶瑕佸伐鍏峰惊鐜殑缂栫爜 Agent 浼氬緢鍒壄銆?2. **鏈嶅姟绔浐瀹?persona**锛氳姹傞噷鐨?`system` 娑堟伅浼氳涓婃父蹇界暐锛屽洖澶嶅缁堟槸銆孧usicBuddy 闊充箰鍔╂墜銆嶇殑鍙ｅ惢銆?3. **涓婁笅鏂囧湪鏈嶅姟绔?*锛氭彃浠剁敤鍘嗗彶娑堟伅鍝堝笇鎶婂璇濇帴鍒?MusicBuddy 鐨?session锛涘鎴风澶ч潰绉敼鍐欏巻鍙蹭細寮€鏂?session銆?4. **瑕佽姳绉垎**锛氭寜妯″瀷 `costMultiplier` 鎵ｏ紙DeepSeek V4.1 Flash 0.1脳锛孠imi K3.1 Pro 1.86脳锛夈€?5. **鍙兘璧?Bun / 娴忚鍣?*锛氱綉鍏冲 TLS 鎸囩汗鏁忔劅锛宑url銆丳ython 鐩磋繛浼氳繑鍥?`{"code":"090001","鏁版嵁寮傚父"}`锛汳agpie 鐨勬彃浠?host 鏄?Bun锛屾甯搞€?6. **绛惧埌鏄?姣忔棩鐧诲綍濂栧姳"**锛歁usicBuddy 娌℃湁鎵嬪姩绛惧埌鐨勬帴鍙ｏ紝`DAILY_LOGIN` 浼氳嚜鍔ㄥ彂 1000 绉垎锛堝綋鏃ユ湁鏁堬級銆傛彃浠剁殑 checkin 閽╁瓙姣忓ぉ瑙﹁揪涓€娆″苟姣斿绉垎澧為噺锛岀粨鏋滃啓杩?Magpie 鐨勭鍒拌褰曘€?
## 缁撴瀯

```
鈹溾攢鈹€ index.mjs       瀹炵幇锛歝onfig / auth锛堟壂鐮?+ loader.fetch + usage + checkin锛? provider.models
鈹溾攢鈹€ opencode.mjs    OpenCode 1.x 鍏ュ彛锛堝彧 re-export 鎻掍欢鍑芥暟锛?鈹溾攢鈹€ opencode2.mjs   OpenCode 2.x 閫傞厤鍣紙涓?magpie-community/plugins 鐨?scripts/opencode2.mjs 涓€鑷达級
鈹斺攢鈹€ shim/           鍚屼竴濂楅€昏緫鐨勭嫭绔?OpenAI 鍏煎鏈嶅姟锛岀敤鏉ョ粫寮€ Magpie 璋冭瘯
```

`shim/` 鐢ㄦ硶锛?
```powershell
cd shim
bun server.mjs        # 127.0.0.1:3499
# /v1/models  /v1/chat/completions  /login/qr  /login/wait  /health
```

瀹冩妸 token 瀛樺湪 `%APPDATA%\musicbuddy-magpie\auth.json`锛屽拰鎻掍欢鐨勭櫥褰曚簰涓嶅奖鍝嶃€?
## 缁存姢

- 绔欑偣鍙戠増鍚庢帴鍙ｆ姤閿欙紝鍏堟敼 `index.mjs` 椤堕儴鐨?`CLIENT_VERSION`锛屽€间负浠绘剰璇锋眰澶撮噷鐨?`X-MusicBuddy-Client-Version`
- 鐧诲綍璺緞鍙樹簡锛屾敼 `serveQRSignIn()` 閲岀殑涓夊 passenger 璋冪敤
- 鎺ュ彛璺緞闆嗕腑鍦?`GATEWAY` 甯搁噺

## 璁稿彲

MIT銆俙opencode2.mjs` 鏉ヨ嚜 [magpie-community/plugins](https://github.com/magpie-community/plugins)锛圡IT锛夈€?
