import data.Project;
import misc.Coords;
import page.Editor;

@:access(WorldTool)
@:access(page.Editor)
@:access(App)
@:access(GenericLevelElementGroup)
class ForkTests {
	static function check(ok:Bool, message:String) {
		if( !ok )
			throw message;
	}

	static function commands() {
		var p = Project.createEmpty("commands.ldtk");
		p.customCommands = [
			{command:"first", when:BeforeSave, os:Windows},
			{command:"second", when:Manual, os:All},
			{command:"third", when:AfterSave, os:Linux},
			{command:"fourth", when:Manual, os:Mac},
		];
		var json = p.toJson();
		check(json.customCommands.length==1 && json.customCommands[0].command=="second", "standard command list");
		check(!Reflect.hasField(json.customCommands[0], "os"), "OS leaked into standard command");
		var raw = ui.ProjectSaver.jsonStringify(p, json);
		js.Node.require("./docs/quicktype/LdtkJson.js").toLdtkJSON(raw);
		var loaded = Project.fromJson("commands.ldtk", haxe.Json.parse(raw));
		for( i => cmd in p.customCommands ) {
			var read = loaded.customCommands[i];
			check(cmd.command==read.command && cmd.os==read.os && cmd.when==read.when, "command order or restriction changed");
		}
		Reflect.deleteField(json, "osRestrictedCommands");
		Reflect.setField(json.customCommands[0], "os", "Mac");
		check(Project.fromJson("legacy.ldtk", json).customCommands[0].os==Mac, "legacy command restriction");
	}

	static function duplicate() {
		var p = Project.createEmpty("levels.ldtk");
		var w = p.worlds[0];
		var a = w.levels[0];
		var b = w.createLevel();
		var layer = p.defs.createLayerDef(Entities);
		var ed = p.defs.createEntityDef();
		var link = ed.createFieldDef(p, F_EntityRef, "Link", false);
		var links = ed.createFieldDef(p, F_EntityRef, "Links", true);
		link.allowOutOfLevelRef = links.allowOutOfLevelRef = true;
		p.tidy();
		var from = a.getLayerInstance(layer).createEntityInstance(ed);
		var to = b.getLayerInstance(layer).createEntityInstance(ed);
		from.x = from.y = to.x = to.y = 32;
		from.getFieldInstance(link,true).setEntityRefTo(0, from, to);
		to.getFieldInstance(links,true).setEntityRefTo(0, to, from);
		var copies = w.duplicateLevels([a,b]);
		var ca = copies[0].getLayerInstance(layer).entityInstances[0];
		var cb = copies[1].getLayerInstance(layer).entityInstances[0];
		check(ca.getFieldInstance(link,false).getEntityRefInstance(0)==cb, "forward link");
		check(cb.getFieldInstance(links,false).getEntityRefInstance(0)==ca, "reverse link");
		check(p.getEntityInstancesReferingTo(to).length==1 && p.getEntityInstancesReferingTo(cb)[0]==ca, "reference index");
		check(copies[0].toJson().iid!=a.iid, "stale copied JSON");
		check(w.duplicateLevel(a).getLayerInstance(layer).entityInstances[0].getFieldInstance(link,false).getEntityRefInstance(0)==null, "external reference");
	}

	// Exercise the real mouse handlers, substituting only the screen and drawing surfaces.
	static function setup(p:Project) {
		var editor = Editor.ME = Type.createEmptyInstance(Editor);
		editor.project = p;
		editor.curWorldIid = p.worlds[0].iid;
		editor.curLevelId = editor.curWorld.levels[0].uid;
		editor.curWorldDepth = 0;
		editor.worldMode = true;
		editor.ge = new misc.GlobalEventDispatcher();
		editor.levelTimelines = new Map();
		editor.doNothingTool = Type.createEmptyInstance(tool.lt.DoNothing);
		editor.camera = cast {
			_cachedPixelRatio:1, rawZoom:1, worldX:0, worldY:0, cd:{ cds:{ nalloc:0 } }
		};
		editor.worldRender = cast {
			root:{ x:0, y:0 }, updateCurrentHighlight:()->{},
			worldLevels:[for( l in editor.curWorld.levels ) l.uid => { renderInvalidated:false }]
		};
		var w = editor.worldTool = Type.createEmptyInstance(WorldTool);
		w.tmpRender = w.marqueeRender = cast {
			clear:()->{}, lineStyle:()->{}, beginFill:()->{}, endFill:()->{}, drawRect:()->{}
		};
		w.resetLevelSelection();
		return editor;
	}

	static function gestures() {
		var p = Project.createEmpty("world.ldtk");
		var world = p.worlds[0];
		world.worldLayout = GridVania;
		var a = world.levels[0];
		var b = world.createLevel();
		var c = world.createLevel();
		var size = world.worldGridWidth;
		a.worldX = 0;
		b.worldX = 2*size;
		c.worldX = 4*size;
		a.worldY = b.worldY = c.worldY = 0;
		c.worldDepth = 1;
		var editor = setup(p);
		var w = editor.worldTool;
		function drag(x:Int, y:Int, tx:Int, ty:Int, ctrl=false, alt=false) {
			App.ME.jsKeyDowns.set(hxd.Key.CTRL,ctrl);
			App.ME.jsMetaKeyDown = ctrl;
			App.ME.jsKeyDowns.set(hxd.Key.ALT,alt);
			w.onMouseDown(new hxd.Event(EPush),new Coords(x,y));
			w.onMouseMove(new hxd.Event(EMove),new Coords(tx,ty));
			w.onMouseUp(new Coords(tx,ty));
		}
		drag(b.worldX-20,-20,b.worldX+20,20);
		check(editor.curLevel==b && w.selectedLevels.length==1, "marquee active level");
		drag(-20,-20,b.worldX+20,20);
		var moves = [];
		editor.ge.addGlobalListener(e->switch e {
			case WorldLevelsMoved(levels,finalMove,_): moves.push({ count:levels.length, done:finalMove });
			case _:
		});
		drag(10,10,size+10,10);
		check(a.worldX==size && b.worldX==3*size, "group translation");
		check(moves.length==2 && moves[0].count==2 && !moves[0].done && moves[1].done, "batched updates");
		// A depth switch during a gesture must stop movement on the previous depth.
		w.onMouseDown(new hxd.Event(EPush),new Coords(size+10,10));
		w.onMouseMove(new hxd.Event(EMove),new Coords(size+30,10));
		editor.selectWorldDepth(1);
		w.onMouseMove(new hxd.Event(EMove),new Coords(2*size+10,10));
		w.onMouseUp(new Coords(2*size+10,10));
		drag(c.worldX+10,10,c.worldX+10,10,true);
		drag(c.worldX+10,10,c.worldX+size+10,10);
		check(a.worldX==size && b.worldX==3*size && c.worldX==5*size, "hidden depth moved");
		drag(c.worldX+10,10,c.worldX+size+10,10,true,true);
		check(editor.curLevel!=c && w.selectedLevels[0]==editor.curLevel, "duplicate selection");
	}

	static function snapping() {
		var p = Project.createEmpty("snap.ldtk");
		var layer = p.defs.createLayerDef(Entities);
		var ed = p.defs.createEntityDef();
		ed.setPivot(0.5,0.5);
		p.tidy();
		var editor = setup(p);
		editor.levelRender = cast { layerInvalidations:new Map<Int,Dynamic>() };
		editor.levelTimelines.set(editor.curLevelId, Type.createEmptyInstance(LevelTimeline));
		var li = editor.curLevel.getLayerInstance(layer);
		var a = li.createEntityInstance(ed);
		var b = li.createEntityInstance(ed);
		a.x = 21;
		b.x = 56;
		a.y = b.y = 24;
		var group = Type.createEmptyInstance(GenericLevelElementGroup);
		group.originalRects = [];
		group.elements = [Entity(li,a), Entity(li,b)];
		var start = new Coords(21,24).cloneRelativeToLayer(li);
		var end = new Coords(37,24).cloneRelativeToLayer(li);
		App.ME.settings.v.grid = false;
		check(group.getMoveDelta(start,new Coords(28,24).cloneRelativeToLayer(li)).x==7, "free movement");
		App.ME.settings.v.grid = true;
		var preview = group.getMoveDelta(start,end);
		group.moveSelecteds(start,end,false);
		check(a.x==40 && a.x==21+preview.x && b.x-a.x==35, "snapped preview and spacing");
	}

	@:access(display.WorldRender)
	@:access(h2d.TileGroup)
	static function rendering() {
		// Supply texture dimensions without a GPU and inspect the actual tile geometry.
		@:privateAccess h3d.Engine.CURRENT = cast { textureColorCache:[-1 => {width:1,height:1}] };
		var p = Project.createEmpty("render.ldtk");
		var neighbor = p.worlds[0].createLevel();
		var editor = setup(p);
		editor.worldMode = false;
		neighbor.worldX = editor.curLevel.worldX + editor.curLevel.pxWid;
		neighbor.worldY = editor.curLevel.worldY;
		var atlas = p.defs.createTilesetDef();
		var grid = p.defs.createLayerDef(IntGrid);
		var tiles = p.defs.createLayerDef(Tiles);
		tiles.tilePivotX = 0.5;
		tiles.tilePivotY = 0;
		tiles.pxOffsetX = 5;
		tiles.pxOffsetY = 3;
		@:privateAccess atlas.relPath = "tiles.png";
		atlas.pxWid = atlas.pxHei = 16;
		@:privateAccess p.imageCache.set(atlas.relPath, cast { tex:{width:16,height:16} });
		neighbor.getLayerInstance(grid).setIntGrid(2,2,1,false);
		var li = neighbor.getLayerInstance(tiles);
		li.addGridTile(0,0,0,0,false,false);
		li.addGridTile(8,0,0,0,false,false);
		var renderer = Type.createEmptyInstance(display.WorldRender);
		var wl : display.WorldRender.WorldLevelRender = cast { render:new h2d.Object() };
		renderer.worldLevels = [neighbor.uid => wl];
		App.ME.settings.v.simplifiedRenderInWorldView = false;
		App.ME.settings.v.nearbyTilesRenderingDist = 1;
		renderer.renderWorldLayers(neighbor,wl);
		var pixels : dn.heaps.PixelGrid = cast wl.render.getChildAt(0);
		check(pixels.getPixelARGB(2,2)!=0, "plain IntGrid missing");
		var full : h2d.TileGroup = cast wl.render.getChildAt(1);
		var edge = wl.edgeLayers.get(tiles.uid);
		check(full.content.triCount()==2 && edge.content.triCount()==2, "nearby tile drawn twice");
		check(full.x+full.content.xMin==133 && full.y+full.content.yMin==3, "tile offset applied twice");
	}

	static function main() {
		Lang.t = new dn.data.GetText();
		App.ME = Type.createEmptyInstance(App);
		App.ME.jsKeyDowns = new Map();
		App.ME.heapsKeyDowns = new Map();
		App.ME.settings = Type.createEmptyInstance(Settings);
		App.ME.settings.v = cast { grid:true, colorBlind:false };
		commands();
		duplicate();
		gestures();
		snapping();
		rendering();
		trace("Fork tests passed");
	}
}
