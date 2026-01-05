export default {
    // 提取重复的token获取逻辑为单独的函数
    async getToken(env) {
        const tokenRequest = new Request('https://coze-token/', {
            method: 'GET',
            headers: { 'Content-Type': 'application/json' }
        });

        const tokenResponse = await env.tokenWorker.fetch(tokenRequest);

        if (!tokenResponse.ok) {
            throw new Error(`Token request failed: ${tokenResponse.status} ${tokenResponse.statusText}`);
        }

        const { access_token: token } = await tokenResponse.json();

        if (!token) {
            throw new Error('Response does not contain access_token');
        }

        return token;
    },

    // 提取API请求逻辑为单独的函数
    async fetchApiData(enddate, env, mode = "壁纸详情页") {
        // 准备请求数据
        const requestData = {
            "workflow_id": String(env.WORKFLOW_ID),
            "parameters": {
                "LIMIT": 1,
                "Mode": mode,
                "Page_Integer": 1,
                "Search_String": String(enddate)
            },
            "connector_id": "1024"
        };

        // 获取token
        const token = await this.getToken(env);

        // 执行API请求
        const apiRequest = new Request('https://api.coze.cn/v1/workflow/run', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify(requestData)
        });

        // 发送请求并获取响应
        const apiResponse = await fetch(apiRequest);
        const apiData = await apiResponse.json();

        // 提取并格式化data字段
        let responseData = apiData;
        if (apiData.data) {
            try {
                responseData = JSON.parse(apiData.data);
            } catch (error) {
                // 如果解析失败，保持原始数据结构
                console.error('Failed to parse data field:', error);
            }
        }

        return responseData;
    },

    async fetch(request, env) {
        const url = new URL(request.url);
        const { pathname, origin } = url;

        // 域名访问跳转 - 所有域名访问都跳转到https://wallpaper.mcyin.com/
        /*
        const allowedOrigin = 'https://wallpaper.mcyin.com';
        if (origin !== allowedOrigin) {
            // 301永久重定向到允许的域名，并保留原始请求路径
            const redirectUrl = allowedOrigin + url.pathname + url.search;
            return new Response('', {
                status: 301,
                headers: {
                    'Location': redirectUrl,
                    'Cache-Control': 'public, max-age=31536000, immutable'
                }
            });
        }
        */

        // 处理/view路径请求
        if (pathname === '/view') {
            try {
                // 从请求中获取enddate参数
                let enddate = '';

                // 先从URL查询参数获取enddate（GET和POST都支持）
                enddate = url.searchParams.get('enddate') || '';

                // 如果是POST请求且URL参数中没有enddate，则尝试从请求体获取
                if (request.method === 'POST' && !enddate) {
                    try {
                        const body = await request.json();
                        enddate = body.enddate || '';
                    } catch (e) {
                        // 尝试从表单数据获取
                        const formData = await request.formData();
                        enddate = formData.get('enddate') || '';
                    }
                }

                // 验证参数
                if (!enddate) {
                    return new Response(JSON.stringify({ error: 'Missing enddate parameter' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
                }

                // 获取API数据 - 传入mode参数为"增加浏览量"
                const apiData = await this.fetchApiData(enddate, env, "增加浏览量");

                // 返回API响应
                return new Response(JSON.stringify(apiData), {
                    status: 200,
                    headers: { 'Content-Type': 'application/json' }
                });

            } catch (err) {
                console.error('Detail API error:', err);
                return new Response(JSON.stringify({ error: err.message }), {
                    status: 500,
                    headers: { 'Content-Type': 'application/json' }
                });
            }
        }

        // 处理/detail路径请求
        if (pathname === '/detail') {
            try {
                // 从请求中获取enddate参数
                const enddate = url.searchParams.get('enddate') || '';

                // 验证参数
                if (!enddate) {
                    return new Response('Missing enddate parameter', { status: 400 });
                }

                // 获取API数据
                const apiData = await this.fetchApiData(enddate, env);

                // 获取detail内容
                const htmlRequest = new Request(new URL('/detail', request.url));
                const htmlResponse = await env.ASSETS.fetch(htmlRequest);

                if (!htmlResponse.ok) {
                    throw new Error(`Failed to fetch detail.html: ${htmlResponse.status}`);
                }

                let htmlContent = await htmlResponse.text();

                // 替换页面内容为API返回的数据
                if (apiData.output && apiData.output[0]) {
                    const { title, copyright, views, enddate, url } = apiData.output[0];

                    // 替换标题
                    if (title) {
                        htmlContent = htmlContent.replace('<title>Wallpaper时光机 - 壁纸详情页 - 图片标题</title>', `<title>Wallpaper时光机 - 壁纸详情页 - ${title}</title>`);
                        // 替换页面中的h1标题文本
                        htmlContent = htmlContent.replace('<h1>图片标题</h1>', `<h1>${title}</h1>`);
                    }

                    // 替换图片描述
                    if (copyright) {
                        htmlContent = htmlContent.replace('<p>图片描述</p>', `<p>${copyright}</p>`);
                    }

                    // 替换浏览量 - 使用typeof检查views是否存在且为number类型，这样0也能被正确替换
                    if (typeof views === 'number') {
                        htmlContent = htmlContent.replace(
                            '<button id="viewsButton"><img src="/images/icons/button/Eye.svg" class="icon" alt="浏览量">图片浏览量</button>',
                            `<button id="viewsButton"><img src="/images/icons/button/Eye.svg" class="icon" alt="浏览量">${views}</button>`
                        );
                    }

                    // 替换日期
                    if (enddate) {
                        htmlContent = htmlContent.replace(
                            '<button id="dateButton"><img src="/images/icons/button/Video.svg" class="icon" alt="日期">图片日期</button>',
                            `<button id="dateButton"><img src="/images/icons/button/Video.svg" class="icon" alt="日期">${enddate}</button>`
                        );
                        htmlContent = htmlContent.replace(
                            `'/view?enddate=enddate'`,
                            `'/view?enddate=${enddate}'`
                        );
                    }

                    // 替换背景图片URL
                    if (url) {
                        const cleanedUrl = url.replace(/`/g, '').trim();
                        // 替换CSS中的默认背景图片
                        htmlContent = htmlContent.replace('background-image: url(\'/images/background-image.webp\');', `background-image: url(${cleanedUrl}&w=3840&h=2160&rs=1&c=1);`);
                        htmlContent = htmlContent.replace('/images/background-image.webp', `${cleanedUrl}`);
                    }
                }

                // 返回修改后的HTML内容
                return new Response(htmlContent, {
                    status: 200,
                    headers: { 'Content-Type': 'text/html; charset=utf-8' }
                });

            } catch (err) {
                console.error('Detail page error:', err);
                return new Response(`Error: ${err.message}`, { status: 500 });
            }
        }

        // 仅处理指定的JS路径请求
        if (['/js/index.js', '/js/app.js'].includes(pathname)) {
            try {
                // 获取token
                const token = await this.getToken(env);

                // 路径相关配置映射表，便于未来扩展
                const pathConfig = {
                    '/js/index.js': { appId: String(env.APP_ID), userInfo: 'WebSDK' },
                    '/js/app.js': { appId: String(env.APP_ID), userInfo: 'AppSDK' }
                };

                const { appId, userInfo } = pathConfig[pathname];

                // 构建SDK初始化代码，使用模板字符串提高可读性
                const jsContent = `new CozeWebSDK.AppWebSDK({
    token: '${token}',
    appId: '${appId}',
    container: '#app',
    userInfo: {
        id: '${userInfo}',
        url: 'https://lf-coze-web-cdn.coze.cn/obj/eden-cn/lm-lgvj/ljhwZthlaukjlkulzlp/coze/coze-logo.png',
        nickname: '${userInfo} ${request.headers.get("User-Agent")}',
    },
    ui: {
        className: 'my-client',
    }
});`;

                // 响应头配置
                const headers = {
                    'Content-Type': 'application/javascript; charset=utf-8',
                    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0',
                };

                return new Response(jsContent, { headers });

            } catch (err) {
                console.error('Token processing error:', err);
                return new Response(`Error: ${err.message}`, { status: 500 });
            }
        }

        // 非目标路径请求转发到静态资源
        return env.ASSETS.fetch(request);
    },
};