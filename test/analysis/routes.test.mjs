// Python のルーティング。包んだ View、継承したルーター、クラスに付けるデコレーターなど。
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { analyzeFiles, mapOf } from '../analyze.mjs';

const analyze = async (files) =>
  mapOf(await analyzeFiles(Object.entries(files).map(([path, text]) => ({ path, text }))));
const apis = async (files) => (await analyze(files)).names('api').sort();

describe('Django の View の指定', () => {
  const urls = (body) => ({
    'app/views.py': `from django.contrib.syndication.views import Feed
from django.http import JsonResponse
from django.views import View
from .models import Lot

class LotView(View):
    def get(self, request):
        return JsonResponse({})

class LotFeed(Feed):
    def items(self):
        return Lot.objects.all()

def top(request):
    return JsonResponse({})
`,
    'app/models.py': `from django.db import models

class Lot(models.Model):
    class Meta:
        db_table = "lot"
`,
    'app/urls.py': `from django.contrib.auth.decorators import login_required
from django.urls import path
from django.views.decorators.cache import cache_page
from . import views

${body}
`,
  });

  it('引数のないクラスのインスタンスを指定しても、ほかの URL を取り出す', async () => {
    const map = await analyze(
      urls('urlpatterns = [path("rss/", views.LotFeed()), path("top/", views.top), path("x/", views.Missing())]'),
    );
    assert.deepEqual(map.names('api').sort(), ['ANY /top', 'GET /rss']);
    assert.deepEqual(map.operations('GET /rss'), ['R lot']);
  });

  it('デコレーターで包んだ View と、変数に代入した View を取り出す', async () => {
    assert.deepEqual(
      await apis(
        urls(`lots = views.LotView.as_view()
urlpatterns = [
    path("a/", login_required(views.LotView.as_view())),
    path("b/", cache_page(60)(views.LotView.as_view())),
    path("c/", lots),
    path("d/", login_required(views.top)),
]`),
      ),
      ['ANY /d', 'GET /a', 'GET /b', 'GET /c'],
    );
  });
});

describe('Django REST Framework のルーター', () => {
  const router = (body) => ({
    'app/views.py': `from rest_framework.viewsets import ReadOnlyModelViewSet

class TagViewSet(ReadOnlyModelViewSet):
    queryset = None

def top(request):
    return None
`,
    'app/urls.py': `from django.urls import include, path
from rest_framework.routers import DefaultRouter
from . import views

router = DefaultRouter()
router.register("tags", views.TagViewSet)
${body}
`,
  });

  it('urls を直接使用する書き方を取り出す', async () => {
    for (const body of [
      'urlpatterns = router.urls',
      'urlpatterns = []\nurlpatterns += router.urls',
      'urlpatterns = [] + router.urls',
      'urlpatterns = [*router.urls]',
    ]) {
      assert.deepEqual(await apis(router(body)), ['GET /tags', 'GET /tags/{pk}'], body);
    }
    assert.deepEqual(
      await apis(router('urlpatterns = [path("api/", include([path("top/", views.top), *router.urls]))]')),
      ['ANY /api/top', 'GET /api/tags', 'GET /api/tags/{pk}'],
    );
  });
});

describe('継承したルーター', () => {
  it('FastAPI の APIRouter を継承したクラスの、接頭辞と依存する処理を取り出す', async () => {
    const map = await analyze({
      'main.py': `from fastapi import APIRouter, Depends, FastAPI

def get_user():
    return 1

class UserRouter(APIRouter):
    def __init__(self, tags=None, prefix="", **kwargs):
        super().__init__(tags=tags, prefix=prefix, dependencies=[Depends(get_user)], **kwargs)

class AdminRouter(APIRouter):
    def __init__(self):
        super().__init__(prefix="/admin")

class App(FastAPI):
    pass

users = UserRouter(prefix="/users")
admin = AdminRouter()
app = App()

@users.get("/me")
def me():
    return 1

@admin.get("/logs")
def logs():
    return 1

app.include_router(users, prefix="/api")
app.include_router(admin, prefix="/api")
`,
    });
    assert.deepEqual(map.names('api').sort(), ['GET /api/admin/logs', 'GET /api/users/me']);
    const user = map.result.nodes.find((n) => n.n === 'main.get_user' || n.n.endsWith('get_user'));
    assert.ok(map.result.edges.some((e) => e.s === 'a:GET /api/users/me' && e.t === user.id));
  });

  it('Flask と Blueprint を継承したクラスの、登録を取り出す', async () => {
    assert.deepEqual(
      await apis({
        'main.py': `from flask import Blueprint, Flask

class App(Flask):
    pass

class Pages(Blueprint):
    pass

pages = Pages("pages", __name__, url_prefix="/pages")

@pages.route("/top")
def top():
    return ""

app = App(__name__)
app.register_blueprint(pages)
`,
      }),
      ['GET /pages/top'],
    );
  });

  it('Flask-RESTful の Api に追加した、登録用のメソッドを取り出す', async () => {
    assert.deepEqual(
      await apis({
        'main.py': `from flask import Flask
from flask_restful import Api, Resource

class MyApi(Api):
    def add_org_resource(self, resource, *urls, **kwargs):
        return self.add_resource(resource, *urls, **kwargs)

class Lots(Resource):
    def get(self):
        return []

api = MyApi()
api.add_org_resource(Lots, "/api/lots", "/api/all-lots", endpoint="lots")
app = Flask(__name__)
api.init_app(app)
`,
      }),
      ['GET /api/all-lots', 'GET /api/lots'],
    );
  });
});

describe('Flask-RESTX', () => {
  it('クラスに付けた route と、Blueprint・Namespace の接頭辞を取り出す', async () => {
    assert.deepEqual(
      await apis({
        'api/lots.py': `from flask_restx import Namespace, Resource

ns = Namespace("lots")

@ns.route("", "/all")
class Lots(Resource):
    def get(self):
        return []

@ns.route("/<int:id>")
class LotDetail(Resource):
    def patch(self, id):
        return {}
`,
        'main.py': `from flask import Blueprint, Flask
from flask_restx import Api, Resource
from api.lots import ns

bp = Blueprint("api", __name__, url_prefix="/api/v1")
api = Api(bp, doc=False)
api.add_namespace(ns, "/lots")
items = api.namespace("items", path="/items")

@items.route("/")
class Items(Resource):
    def get(self):
        return []

app = Flask(__name__)
app.register_blueprint(bp)
`,
      }),
      ['GET /api/v1/items', 'GET /api/v1/lots', 'GET /api/v1/lots/all', 'PATCH /api/v1/lots/{id}'],
    );
  });
});

describe('Python のデータベース操作', () => {
  it('execute(*args) を含む関数の、ほかの処理を解析する', async () => {
    const map = await analyze({
      'main.py': `from fastapi import FastAPI
app = FastAPI()

def run(cur, *args):
    cur.execute(*args)

@app.get("/lots")
def lots(cur, *args):
    cur.execute(*args)
    cur.execute("SELECT id FROM lot")
    return cur.fetchall()
`,
      'schema.sql': 'CREATE TABLE lot (id int);',
    });
    assert.deepEqual(map.operations('GET /lots'), ['R lot']);
  });

  it('ライブラリーと同じ名前のファイルから、そのライブラリーを取り込む', async () => {
    const map = await analyze({
      'app/__init__.py': '',
      'app/models/__init__.py': '',
      'app/models/tortoise.py': `from tortoise import fields, models

class Lot(models.Model):
    lot_no = fields.TextField()

    class Meta:
        table = "lot"
`,
    });
    assert.deepEqual(map.names('table'), ['lot']);
  });
});
