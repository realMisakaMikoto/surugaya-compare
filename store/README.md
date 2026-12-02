# Chrome Web Store 提交材料

扩展上传文件：`../dist/surugaya-compare-0.1.1.zip`。ZIP 根目录含 manifest.json。

每个语言目录包含 `listing.txt` 和 `screenshot-1280x800.png`。截图为正式扩展在可重复测试网页中的真实运行画面，图上已注明演示价格，不代表实时商品价格。扩展图标在 `../extension/icons`，128px 图标为原创设计。

## 权限用途

| 权限 | 提交表中的用途说明 |
|---|---|
| `https://www.suruga-ya.jp/*` | 在国内站商品及列表页识别商品 ID、显示比价，并读取对应商品的自营报价、库存和其他店铺最低起价。不会读取账户、订单或支付页面资料。 |
| `https://www.suruga-ya.com/*` | 在国际站六语言商品及列表页显示比价，并直接读取对应商品报价和库存。 |
| `storage` | 在本地保存启停设置、最近使用的国际站语言及最多五百个商品的规范化报价；有效期五分钟。session 存储用于站点暂停状态和后台读取标签页的安全清理。 |
| `offscreen` | 使用 DOMParser 解析直接获取的公开商品 HTML，不执行远程脚本。 |
| `declarativeNetRequestWithHostAccess` | 模拟普通商品页面 GET 的请求头。规则限定为本扩展发起、两个已授权站点、商品详情路径和 GET 方法，不匹配网页购物或账户请求。 |

English summary: Host access is restricted to the two supported stores. Storage keeps local preferences and a bounded price cache. Offscreen DOM parsing extracts normalized prices. Header rules only match this extension's own GET requests to supported product paths. There is no publisher server, advertising, telemetry, remote extension code or sale of user data.

单一用途：比较同一商品在駿河屋日本国内站和国际站的日元销售价格。

## 隐私材料

`privacy.html` 是无需运行脚本的中英双语静态页，可上传到自己的静态网站。提交前需要填入实际公开 HTTPS 地址。不要把本地文件路径或占位地址填进商店表单。

扩展自身没有向开发者传输数据，但会读取商品信息、在本地缓存，并向目标购物网站请求页面；按实际行为填写隐私申报，不要简单宣称“完全不处理任何数据”。浏览器请求可能携带既有网站 Cookie，后台网页可能加载网站自己的外部资源；扩展不读取 Cookie。

## 提交前仍需完成

用户已于 2026-12-02 确认手动验收完成。自动化结果另行保留：规则／浏览器回归通过，正常 Chrome 有 12 项自动实网断言；隔离浏览器的严格冷启动实网检查仍可能被网站验证拦截，不将人工验收改写为自动通过。

之后发布隐私页、填写发布者及支持信息，再由用户提交商店审核。本次未登录发布者后台、未支付费用、未提交上架。
